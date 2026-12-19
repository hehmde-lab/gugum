package com.gugum.familyservice.memory;

import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.Set;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

record MemoryDates(
        @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
        @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to,
        String zone) {
    static final Bounds ALL = new Bounds(null, null, null, null);
    private static final Set<String> ZONES = ZoneId.getAvailableZoneIds();

    // Unknown camera offsets are stored as wall time in UTC. Only real instants
    // (including the addition fallback) should be converted to the viewer's day.
    record Bounds(Instant start, Instant end, Instant wallStart, Instant wallEnd) {}

    record CalendarRange(LocalDate from, LocalDate to) {}

    static ZoneId viewerZone(String zone) {
        if (zone == null) return ZoneOffset.UTC;
        if (!ZONES.contains(zone)) throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        return ZoneId.of(zone);
    }

    Bounds bounds() {
        ZoneId viewer = viewerZone(zone);
        if ((from != null && to != null && from.isAfter(to))
                || invalidYear(from)
                || invalidYear(to)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        }
        if (from == null && to == null) return ALL;
        LocalDate until = to == null ? null : to.plusDays(1);
        return new Bounds(
                startOfDay(from, viewer), startOfDay(until, viewer),
                startOfDay(from, ZoneOffset.UTC), startOfDay(until, ZoneOffset.UTC));
    }

    private static boolean invalidYear(LocalDate date) {
        return date != null && (date.getYear() < 1 || date.getYear() > 9999);
    }

    private static Instant startOfDay(LocalDate day, ZoneId zone) {
        return day == null ? null : day.atStartOfDay(zone).toInstant();
    }
}
