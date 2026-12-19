package com.gugum.familyservice.memory;

import jakarta.persistence.Column;
import jakarta.persistence.Embeddable;
import java.time.Instant;
import java.time.temporal.ChronoUnit;

@Embeddable
record CaptureMetadata(
        Instant capturedAt,
        Boolean captureTimeUnzoned,
        Integer width,
        Integer height,
        Long durationMs,
        @Column(length = 128) String cameraMake,
        @Column(length = 128) String cameraModel) {

    CaptureMetadata {
        // Reject sentinel or corrupt dates. Allow clocks a day ahead for zone-less EXIF.
        capturedAt = validMediaTime(capturedAt);
        captureTimeUnzoned = capturedAt != null && Boolean.TRUE.equals(captureTimeUnzoned);
        if (width == null || height == null || width <= 0 || height <= 0) {
            width = height = null;
        }
        if (durationMs != null && durationMs <= 0) durationMs = null;
        cameraMake = label(cameraMake);
        cameraModel = label(cameraModel);
    }

    static Instant validMediaTime(Instant time) {
        if (time == null
                || time.isBefore(Instant.parse("1800-01-01T00:00:00Z"))
                || time.isAfter(Instant.now().plus(1, ChronoUnit.DAYS))) return null;
        return time;
    }

    private static String label(String value) {
        if (value == null
                || value.isBlank()
                || value.length() > 128
                || value.codePoints().anyMatch(Character::isISOControl)) return null;
        return value.strip();
    }
}
