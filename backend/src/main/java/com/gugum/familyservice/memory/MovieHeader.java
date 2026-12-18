package com.gugum.familyservice.memory;

import java.nio.ByteBuffer;
import java.time.Instant;

/**
 * Read only the fixed movie and track fields shared by MP4 and QuickTime, without allocating
 * buffers based on untrusted box sizes or descending into arbitrary nested boxes.
 */
final class MovieHeader {
    private static final int MOOV = 0x6d6f6f76;
    private static final int MVHD = 0x6d766864;
    private static final int TRAK = 0x7472616b;
    private static final int TKHD = 0x746b6864;
    private static final Instant EPOCH = Instant.parse("1904-01-01T00:00:00Z");

    private final ByteBuffer bytes;
    private final long gap;
    private Instant capturedAt;
    private Long durationMs;
    private Integer width;
    private Integer height;

    private MovieHeader(ByteBuffer bytes, long size) {
        this.bytes = bytes;
        gap = size - bytes.capacity();
    }

    static CaptureMetadata read(ByteBuffer bytes, long size) {
        MovieHeader movie = new MovieHeader(bytes, size);
        movie.boxes(0, size, 0);
        return new CaptureMetadata(
                movie.capturedAt, false, movie.width, movie.height, movie.durationMs, null, null);
    }

    private void boxes(long start, long end, int parent) {
        while (end - start >= 8) {
            int offset = offset(start, 8);
            if (offset < 0) return;
            long length = Integer.toUnsignedLong(bytes.getInt(offset));
            int type = bytes.getInt(offset + 4);
            int header = length == 1 ? 16 : 8;
            if (header == 16) {
                if (offset(start, 16) < 0) return;
                length = bytes.getLong(offset + 8);
            }
            if (length == 0) length = end - start;
            if (length < header || length > end - start) return;
            if ((parent == 0 && type == MOOV)
                    || (parent == MOOV && type == TRAK && width == null)) {
                boxes(start + header, start + length, type);
            } else if ((parent == MOOV && type == MVHD) || (parent == TRAK && type == TKHD)) {
                readFields(type, start + header, length - header);
            }
            start += length;
        }
    }

    // Map a file offset into one of the retained windows. Never bridge an omitted range.
    private int offset(long at, int length) {
        if (gap == 0 || at + length <= bytes.capacity() / 2) return (int) at;
        if (at >= bytes.capacity() / 2 + gap) return (int) (at - gap);
        return -1;
    }

    private void readFields(int type, long start, long size) {
        int offset = offset(start, 1);
        if (size < 1 || offset < 0) return;
        int version = bytes.get(offset);
        if (version != 0 && version != 1) return;
        int required = (type == MVHD ? 20 : 84) + version * 12;
        if (size < required || offset(start, required) < 0) return;
        if (type == TKHD) {
            int w = bytes.getInt(offset + required - 8) >>> 16;
            int h = bytes.getInt(offset + required - 4) >>> 16;
            if (w > 0 && h > 0) {
                width = w;
                height = h;
            }
            return;
        }
        long seconds =
                version == 1
                        ? bytes.getLong(offset + 4)
                        : Integer.toUnsignedLong(bytes.getInt(offset + 4));
        if (seconds > 0 && seconds < 10_000_000_000L) capturedAt = EPOCH.plusSeconds(seconds);
        long scale = Integer.toUnsignedLong(bytes.getInt(offset + 12 + version * 8));
        long ticks =
                version == 1
                        ? bytes.getLong(offset + 24)
                        : Integer.toUnsignedLong(bytes.getInt(offset + 16));
        if (scale > 0
                && ticks > 0
                && ticks < Long.MAX_VALUE / 1000
                && !(version == 0 && ticks == 0xffffffffL)) {
            durationMs = ticks * 1000 / scale;
        }
    }
}
