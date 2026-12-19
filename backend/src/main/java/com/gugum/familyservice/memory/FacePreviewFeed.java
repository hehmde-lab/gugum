package com.gugum.familyservice.memory;

import com.gugum.familyservice.album.AlbumService;
import com.gugum.familyservice.media.MediaStorage;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.*;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

@Component
class FacePreviewFeed {
    private final JdbcTemplate db;
    private final MediaStorage storage;
    private final MemoryRepository memories;
    private final int maxSize;
    private final int expiry;

    FacePreviewFeed(
            JdbcTemplate db,
            MediaStorage storage,
            MemoryRepository memories,
            @Value("${app.memory.preview-feed-max-size:60}") int maxSize,
            @Value("${app.media.url-expiry-seconds:900}") int expiry) {
        this.db = db;
        this.storage = storage;
        this.memories = memories;
        this.maxSize = maxSize;
        this.expiry = expiry;
    }

    MemoryPreviewChunkResponse load(
            long id,
            Long album,
            String person,
            long revision,
            String cursor,
            int size,
            MemoryDates.Bounds dates) {
        int limit = Math.max(1, Math.min(size, maxSize));
        String prefix = id + ":" + person + ":" + revision + ":" + album + ":";
        if (!dates.equals(MemoryDates.ALL)) prefix += dates + ":";
        long offset = offset(prefix, cursor);
        boolean category = person.startsWith("category:");
        String filter = category ? person.substring("category:".length()) : person;
        var matches =
                "select distinct f.asset_id "
                        + FaceQueries.ACTIVE
                        + FaceQueries.IN_ALBUM
                        + (category
                                ? " and f.id in (select id from detection_categories where"
                                        + " category=?)"
                                : " and f.person_id=?" + FaceQueries.VISIBLE_GROUP);
        var params = new ArrayList<Object>(Arrays.asList(id, album, album, filter));
        if (dates.start() != null) {
            matches +=
                    """
                     and case when m.capture_time_unzoned and m.captured_at is not null
                             then ? <= (m.captured_at at time zone 'UTC')
                             else ? <= (coalesce(m.captured_at,m.file_modified_at,m.created_at) at time zone 'UTC') end
                    """;
            params.add(dates.wallStart().atOffset(ZoneOffset.UTC));
            params.add(dates.start().atOffset(ZoneOffset.UTC));
        }
        if (dates.end() != null) {
            matches +=
                    """
                     and case when m.capture_time_unzoned and m.captured_at is not null
                             then ? > (m.captured_at at time zone 'UTC')
                             else ? > (coalesce(m.captured_at,m.file_modified_at,m.created_at) at time zone 'UTC') end
                    """;
            params.add(dates.wallEnd().atOffset(ZoneOffset.UTC));
            params.add(dates.end().atOffset(ZoneOffset.UTC));
        }
        long count =
                db.queryForObject(
                        "select count(*) from (" + matches + ") matches",
                        Long.class,
                        params.toArray());
        params.add(limit);
        params.add(offset);
        var memberships = new HashMap<Long, List<Long>>();
        var items =
                db.query(
                        """
select m.id,m.title,m.content,m.created_by_email,m.created_at at time zone 'UTC',a.id,a.original_filename,
    a.content_type,coalesce(a.uploaded_size_bytes,a.expected_size_bytes),a.preview_small_object_key,
    m.captured_at at time zone 'UTC',m.capture_time_unzoned,m.file_modified_at at time zone 'UTC'
from memory_assets a join memories m on m.id=a.memory_id
where a.id in (
"""
                                + matches
                                + ") order by coalesce(m.captured_at,m.file_modified_at,m.created_at) desc,m.id desc,a.created_at,a.id limit ?"
                                + " offset ?",
                        (r, n) -> {
                            long memory = r.getLong(1);
                            var captured = r.getObject(11, OffsetDateTime.class);
                            var modified = r.getObject(13, OffsetDateTime.class);
                            var asset =
                                    new MemoryAssetResponse(
                                            r.getString(6),
                                            r.getString(7),
                                            r.getString(8),
                                            r.getLong(9),
                                            MemoryAssetStatus.READY,
                                            null,
                                            null,
                                            storage.createViewUrl(r.getString(10)),
                                            PreviewStatus.READY,
                                            null,
                                            Instant.now().plusSeconds(expiry),
                                            null,
                                            null);
                            return new MemoryPreviewItemResponse(
                                    new MemoryResponse(
                                            memory,
                                            memberships.computeIfAbsent(
                                                    memory, key -> new ArrayList<>()),
                                            r.getString(2),
                                            r.getString(3),
                                            r.getString(4),
                                            r.getObject(5, OffsetDateTime.class).toInstant(),
                                            modified == null ? null : modified.toInstant(),
                                            captured == null ? null : captured.toInstant(),
                                            r.getBoolean(12),
                                            List.of(asset)),
                                    asset.id());
                        },
                        params.toArray());
        if (!items.isEmpty()) {
            for (var membership :
                    memories.findAlbumMembershipsByMemoryIds(List.copyOf(memberships.keySet()))) {
                memberships
                        .get(membership.getMemoryId())
                        .add(
                                membership.getNoAlbum()
                                        ? AlbumService.NO_ALBUM_ID
                                        : membership.getAlbumId());
            }
            memberships.values().forEach(list -> list.sort(Long::compareTo));
        }
        long next = offset + items.size();
        return new MemoryPreviewChunkResponse(
                items, next < count ? prefix + next : null, next < count, count);
    }

    private long offset(String prefix, String cursor) {
        if (cursor == null || cursor.isBlank()) return 0;
        if (!cursor.startsWith(prefix)) throw new StaleFaceException();
        try {
            int value = Integer.parseInt(cursor.substring(prefix.length()));
            if (value < 0) throw new InvalidFaceRequest();
            return value;
        } catch (NumberFormatException e) {
            throw new InvalidFaceRequest();
        }
    }
}
