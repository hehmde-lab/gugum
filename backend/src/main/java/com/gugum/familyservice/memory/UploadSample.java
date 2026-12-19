package com.gugum.familyservice.memory;

import com.drew.imaging.jpeg.JpegMetadataReader;
import com.drew.imaging.jpeg.JpegProcessingException;
import com.drew.lang.ByteArrayReader;
import com.drew.metadata.Metadata;
import com.drew.metadata.exif.ExifIFD0Directory;
import com.drew.metadata.exif.ExifReader;
import com.drew.metadata.exif.ExifSubIFDDirectory;
import com.drew.metadata.jpeg.JpegDirectory;
import com.drew.metadata.jpeg.JpegReader;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.time.DateTimeException;
import java.time.Instant;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.time.format.ResolverStyle;
import java.util.Arrays;
import java.util.List;

/** Keep only the ends of a streamed file. The movie header can follow gigabytes of media. */
final class UploadSample {
    static final int WINDOW = 512 * 1024;
    private static final DateTimeFormatter EXIF_DATE =
            DateTimeFormatter.ofPattern("uuuu:MM:dd HH:mm:ss")
                    .withResolverStyle(ResolverStyle.STRICT);
    private final byte[] bytes;
    private final long size;
    private long position;

    UploadSample(long size) {
        this.size = size;
        bytes = new byte[(int) Math.min(size, 2 * WINDOW)];
    }

    void accept(byte value) {
        if (position < WINDOW) bytes[(int) position] = value;
        else if (size - position <= WINDOW) bytes[bytes.length - (int) (size - position)] = value;
        position++;
    }

    void accept(byte[] data, int offset, int count) {
        int head = (int) Math.min(count, Math.max(0, WINDOW - position));
        if (head > 0) System.arraycopy(data, offset, bytes, (int) position, head);
        long remaining = size - (position + count);
        int tail = (int) Math.min(count - head, Math.max(0, WINDOW - remaining));
        if (tail > 0)
            System.arraycopy(
                    data,
                    offset + count - tail,
                    bytes,
                    bytes.length - (int) remaining - tail,
                    tail);
        position += count;
    }

    CaptureMetadata extract() {
        if (size < 10) return null;
        try {
            ByteBuffer header = ByteBuffer.wrap(bytes);
            if (header.getShort(0) == (short) 0xffd8) return jpeg();
            if (header.getLong(0) == 0x89504e470d0a1a0aL && header.getInt(12) == 0x49484452) {
                return photo(exifChunk(header, true), header.getInt(16), header.getInt(20));
            }
            if (header.getInt(0) == 0x52494646 && header.getInt(8) == 0x57454250) {
                return photo(exifChunk(header, false), null, null);
            }
            if (header.getInt(0) == 0x47494638) {
                header.order(ByteOrder.LITTLE_ENDIAN);
                return new CaptureMetadata(
                        null,
                        false,
                        Short.toUnsignedInt(header.getShort(6)),
                        Short.toUnsignedInt(header.getShort(8)),
                        null,
                        null,
                        null);
            }
            if (header.getInt(4) == 0x66747970) return MovieHeader.read(header, size);
        } catch (IOException | JpegProcessingException | RuntimeException malformed) {
            // Optional metadata must not fail a valid upload or expose file contents in logs.
        }
        return null;
    }

    private CaptureMetadata jpeg() throws IOException, JpegProcessingException {
        int length = bytes.length == size ? bytes.length : WINDOW;
        var data =
                JpegMetadataReader.readMetadata(
                        new ByteArrayInputStream(bytes, 0, length),
                        List.of(new JpegReader(), new ExifReader()));
        var image = data.getFirstDirectoryOfType(JpegDirectory.class);
        return photo(
                data,
                image == null ? null : image.getInteger(JpegDirectory.TAG_IMAGE_WIDTH),
                image == null ? null : image.getInteger(JpegDirectory.TAG_IMAGE_HEIGHT));
    }

    // Read just the EXIF chunk, without inflating any compressed image or text data.
    private Metadata exifChunk(ByteBuffer header, boolean png) {
        var data = new Metadata();
        int limit = bytes.length == size ? bytes.length : WINDOW;
        for (int p = png ? 8 : 12; p <= limit - 8; ) {
            // PNG stores length then type. WebP stores type then little-endian length.
            int length = png ? header.getInt(p) : Integer.reverseBytes(header.getInt(p + 4));
            if (length < 0 || length > limit - p - 8) break;
            if (png ? header.getInt(p + 4) == 0x65584966 : header.getInt(p) == 0x45584946) {
                var chunk = Arrays.copyOfRange(bytes, p + 8, p + 8 + length);
                int offset =
                        ExifReader.startsWithJpegExifPreamble(chunk)
                                ? ExifReader.JPEG_SEGMENT_PREAMBLE.length()
                                : 0;
                new ExifReader().extract(new ByteArrayReader(chunk), data, offset);
                break;
            }
            p += 8 + length + (png ? 4 : length % 2);
        }
        return data;
    }

    private static CaptureMetadata photo(Metadata data, Integer width, Integer height) {
        var camera = data.getFirstDirectoryOfType(ExifIFD0Directory.class);
        var exif = data.getFirstDirectoryOfType(ExifSubIFDDirectory.class);
        var time =
                captureTime(
                        exif,
                        ExifSubIFDDirectory.TAG_DATETIME_ORIGINAL,
                        ExifSubIFDDirectory.TAG_TIME_ZONE_ORIGINAL);
        if (time == null)
            time =
                    captureTime(
                            exif,
                            ExifSubIFDDirectory.TAG_DATETIME_DIGITIZED,
                            ExifSubIFDDirectory.TAG_TIME_ZONE_DIGITIZED);
        return new CaptureMetadata(
                time == null ? null : time.instant(),
                time != null && time.unzoned(),
                width,
                height,
                null,
                camera == null ? null : camera.getString(ExifIFD0Directory.TAG_MAKE),
                camera == null ? null : camera.getString(ExifIFD0Directory.TAG_MODEL));
    }

    private record PhotoTime(Instant instant, boolean unzoned) {}

    private static PhotoTime captureTime(ExifSubIFDDirectory exif, int dateTag, int offsetTag) {
        if (exif == null) return null;
        String date = exif.getString(dateTag);
        if (date == null) return null;
        String offset = exif.getString(offsetTag);
        boolean unzoned = offset == null || offset.isBlank();
        try {
            // Encode wall time at UTC for ordering when the camera omitted its offset.
            ZoneOffset zone = unzoned ? ZoneOffset.UTC : ZoneOffset.of(offset.strip());
            return new PhotoTime(
                    LocalDateTime.parse(date.strip(), EXIF_DATE).toInstant(zone), unzoned);
        } catch (DateTimeException invalid) {
            return null;
        }
    }
}
