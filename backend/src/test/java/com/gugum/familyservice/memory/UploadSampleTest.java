package com.gugum.familyservice.memory;

import static org.assertj.core.api.Assertions.assertThat;

import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.HexFormat;
import org.junit.jupiter.api.Test;

class UploadSampleTest {
    @Test
    void usesExifDigitizedTimeWithItsOwnOffsetWhenOriginalIsMissing() {
        byte[] data = jpeg("2020:01:01 00:30:00", "+02:00");
        ByteBuffer.wrap(data).putShort(64, (short) 0x9004).putShort(76, (short) 0x9012);
        var date = read(data);
        assertThat(date.capturedAt()).isEqualTo(Instant.parse("2019-12-31T22:30:00Z"));
        assertThat(date.captureTimeUnzoned()).isFalse();
    }

    @Test
    void readsPngAndWebpExifWithoutDecodingTheImage() {
        byte[] jpeg = jpeg("2019:04:05 06:07:08", "      ");
        byte[] tiff = java.util.Arrays.copyOfRange(jpeg, 12, 119);
        var png =
                ByteBuffer.allocate(45 + tiff.length)
                        .put(HexFormat.of().parseHex("89504e470d0a1a0a0000000d49484452"))
                        .putInt(640)
                        .putInt(480)
                        .position(33)
                        .putInt(tiff.length)
                        .putInt(0x65584966)
                        .put(tiff);
        byte[] exif = java.util.Arrays.copyOfRange(jpeg, 6, 119);
        var webp =
                ByteBuffer.allocate(20 + exif.length + 1)
                        .putInt(0x52494646)
                        .putInt(Integer.reverseBytes(exif.length + 13))
                        .putInt(0x57454250)
                        .putInt(0x45584946)
                        .putInt(Integer.reverseBytes(exif.length))
                        .put(exif);
        for (var bytes : new ByteBuffer[] {png, webp}) {
            assertThat(read(bytes.array()).capturedAt())
                    .isEqualTo(Instant.parse("2019-04-05T06:07:08Z"));
        }
        png.putInt(33, Integer.MAX_VALUE);
        assertThat(read(png.array()).capturedAt()).isNull();
        assertThat(read(png.array()).width()).isEqualTo(640);
    }

    @Test
    void zoneLessPhotoUsesUtcAndInvalidDatesPreserveOtherFields() {
        var unzoned = read(jpeg("2023:12:01 04:05:06", "      "));
        assertThat(unzoned.captureTimeUnzoned()).isTrue();
        assertThat(unzoned.capturedAt()).isEqualTo(Instant.parse("2023-12-01T04:05:06Z"));
        for (String invalid :
                new String[] {
                    "2023:02:29 04:05:06", "0000:00:00 00:00:00", "9999:12:01 04:05:06"
                }) {
            var metadata = read(jpeg(invalid, "      "));
            assertThat(metadata.capturedAt()).isNull();
            assertThat(metadata.captureTimeUnzoned()).isFalse();
            assertThat(metadata.width()).isEqualTo(800);
        }
    }

    @Test
    void readsQuickTimeMovieAfterLargeMediaBodyAndSkipsMissingTimestamp() {
        int mediaLength = 2_000_000;
        ByteBuffer bytes = ByteBuffer.allocate(16 + mediaLength + 136);
        bytes.putInt(16).putInt(0x66747970).putLong(0); // ftyp
        bytes.putInt(mediaLength).putInt(0x6d646174); // mdat
        bytes.position(16 + mediaLength);
        bytes.putInt(136).putInt(0x6d6f6f76); // moov
        bytes.putInt(28).putInt(0x6d766864).putInt(0); // mvhd
        int creation = bytes.position();
        bytes.putInt((int) 3_660_681_600L).putInt(0).putInt(600).putInt(900);
        bytes.putInt(100).putInt(0x7472616b); // trak
        bytes.putInt(92).putInt(0x746b6864); // tkhd
        bytes.position(bytes.capacity() - 8).putInt(1920 << 16).putInt(1080 << 16);
        var result = read(bytes.array());
        assertThat(result.capturedAt()).isEqualTo(Instant.parse("2020-01-01T00:00:00Z"));
        assertThat(result.durationMs()).isEqualTo(1500);
        assertThat(result.width()).isEqualTo(1920);
        assertThat(result.height()).isEqualTo(1080);
        bytes.putInt(creation, 0);
        assertThat(read(bytes.array()).capturedAt()).isNull();
    }

    @Test
    void ignoresTruncatedOrUnsupportedInput() {
        assertThat(read(new byte[20])).isNull();
        assertThat(read(HexFormat.of().parseHex("89504e470d0a1a0a00000000"))).isNull();
        assertThat(read(HexFormat.of().parseHex("ffd8ffe1ffff123456789000"))).isNull();
    }

    private CaptureMetadata read(byte[] data) {
        var sample = new UploadSample(data.length);
        sample.accept(data, 0, data.length);
        return sample.extract();
    }

    // Minimal JPEG header with an EXIF primary IFD, Exif sub-IFD and baseline frame.
    static byte[] jpeg(String date, String offset) {
        return ByteBuffer.allocate(134)
                .put(HexFormat.of().parseHex("ffd8ffe100734578696600004d4d002a00000008"))
                .putShort((short) 3)
                .put(HexFormat.of().parseHex("010f00020000000441424300"))
                .put(HexFormat.of().parseHex("011000020000000431323300"))
                .put(HexFormat.of().parseHex("876900040000000100000032"))
                .putInt(0)
                .putShort((short) 2)
                .put(HexFormat.of().parseHex("900300020000001400000050"))
                .put(HexFormat.of().parseHex("901100020000000700000064"))
                .putInt(0)
                .put(date.getBytes(StandardCharsets.US_ASCII))
                .put((byte) 0)
                .put(offset.getBytes(StandardCharsets.US_ASCII))
                .put((byte) 0)
                .put(HexFormat.of().parseHex("ffc0000b080258032001011100ffd9"))
                .array();
    }
}
