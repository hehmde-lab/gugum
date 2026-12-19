package com.gugum.familyservice.memory;

import com.gugum.familyservice.album.AlbumRepository;
import com.gugum.familyservice.album.AlbumService;
import com.gugum.familyservice.collection.CollectionAccessService;
import com.gugum.familyservice.collection.RequestActor;
import com.gugum.familyservice.media.MediaStorage;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HexFormat;
import java.util.List;
import java.util.Map;
import java.util.StringJoiner;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

@Service
class DuplicateService {
    private static final int PAGE_SIZE = 100;
    private static final String ACTIVE =
            """
            from memory_assets a join memories memory on memory.id=a.memory_id
            where memory.collection_id=:collectionId and memory.deleted_at is null and a.status='READY'
            """
                    + MemoryRepository.BROWSEABLE_MEMORY;
    private static final String SIZE = "coalesce(a.uploaded_size_bytes,a.expected_size_bytes)";
    private static final String MATCHES =
            """
            select files.file_id, memory.id, a.id, memory.title, memory.created_at at time zone 'UTC',
                   memory.captured_at at time zone 'UTC', memory.capture_time_unzoned,
                   (select count(*) from memory_assets s where s.memory_id=memory.id and s.status='READY'),
                   case when a.preview_status='READY' then a.preview_small_object_key end,
                   memory.file_modified_at at time zone 'UTC'
            from {source} files(file_id,size_bytes,sha256)
            join memory_assets a on a.sha256 is not null and a.sha256=files.sha256
                and coalesce(a.uploaded_size_bytes,a.expected_size_bytes)=files.size_bytes
            join memories memory on memory.id=a.memory_id
            where memory.collection_id=:collectionId and memory.deleted_at is null and a.status='READY'
            """
                    + MemoryRepository.BROWSEABLE_MEMORY;

    private final NamedParameterJdbcTemplate db;
    private final CollectionAccessService access;
    private final MemoryRepository memories;
    private final AlbumRepository albums;
    private final AlbumService albumService;
    private final MediaStorage storage;
    private final MemoryService memoryService;

    DuplicateService(
            NamedParameterJdbcTemplate db,
            CollectionAccessService access,
            MemoryRepository memories,
            AlbumRepository albums,
            AlbumService albumService,
            MediaStorage storage,
            MemoryService memoryService) {
        this.db = db;
        this.access = access;
        this.memories = memories;
        this.albums = albums;
        this.albumService = albumService;
        this.storage = storage;
        this.memoryService = memoryService;
    }

    DuplicateCandidates candidates(long collectionId, List<Long> sizes, RequestActor actor) {
        access.requireContribute(collectionId, actor);
        var args = Map.of("collectionId", collectionId, "sizes", sizes);
        List<Long> matches =
                db.queryForList(
                        "select distinct "
                                + SIZE
                                + " "
                                + ACTIVE
                                + " and a.sha256 is not null and "
                                + SIZE
                                + " in (:sizes)",
                        args,
                        Long.class);
        boolean incomplete =
                Boolean.TRUE.equals(
                        db.queryForObject(
                                "select exists(select 1 " + ACTIVE + " and a.sha256 is null)",
                                args,
                                Boolean.class));
        return new DuplicateCandidates(matches, incomplete);
    }

    DuplicatePage matches(long collectionId, MatchRequest request, RequestActor actor) {
        access.requireContribute(collectionId, actor);
        Map<String, Object> params = new HashMap<>();
        var rows = new StringJoiner(",", "(values ", ")");
        for (int i = 0; i < request.files().size(); i++) {
            var file = request.files().get(i);
            params.put("id" + i, file.id());
            params.put("size" + i, file.sizeBytes());
            params.put("digest" + i, HexFormat.of().parseHex(file.sha256()));
            rows.add(
                    "(cast(:id%d as varchar(64)), cast(:size%d as bigint), cast(:digest%d as bytea))"
                            .formatted(i, i, i));
        }
        return page(
                collectionId, MATCHES.replace("{source}", rows.toString()), params, request.page());
    }

    DuplicatePage recheck(long collectionId, RecheckRequest request, RequestActor actor) {
        access.requireContribute(collectionId, actor);
        String source =
                "(select a.id, " + SIZE + ", a.sha256 " + ACTIVE + " and a.id in (:assetIds))";
        Map<String, Object> params = new HashMap<>();
        params.put("assetIds", request.assetIds());
        return page(
                collectionId,
                MATCHES.replace("{source}", source) + " and files.file_id<>a.id",
                params,
                request.page());
    }

    private DuplicatePage page(
            long collectionId, String sql, Map<String, Object> params, int page) {
        params.put("collectionId", collectionId);
        params.put("offset", (long) page * PAGE_SIZE);
        params.put("limit", PAGE_SIZE + 1);
        Map<Long, List<Long>> memberships = new HashMap<>();
        List<DuplicateMatch> results =
                db.query(
                        sql + " order by files.file_id,memory.id,a.id limit :limit offset :offset",
                        params,
                        (row, index) -> {
                            long memoryId = row.getLong(2);
                            var timestamp = row.getObject(6, OffsetDateTime.class);
                            String key = row.getString(9);
                            var modified = row.getObject(10, OffsetDateTime.class);
                            return new DuplicateMatch(
                                    row.getString(1),
                                    memoryId,
                                    row.getString(3),
                                    row.getString(4),
                                    row.getObject(5, OffsetDateTime.class).toInstant(),
                                    modified == null ? null : modified.toInstant(),
                                    timestamp == null ? null : timestamp.toInstant(),
                                    row.getBoolean(7),
                                    memberships.computeIfAbsent(memoryId, id -> new ArrayList<>()),
                                    row.getInt(8),
                                    key == null ? null : storage.createViewUrl(key));
                        });
        memoryService
                .externalAlbumIds(List.copyOf(memberships.keySet()))
                .forEach((id, ids) -> memberships.get(id).addAll(ids));
        return new DuplicatePage(
                results.subList(0, Math.min(results.size(), PAGE_SIZE)),
                results.size() > PAGE_SIZE);
    }

    @Transactional
    public void link(long collectionId, LinkRequest request, RequestActor actor) {
        access.requireContribute(collectionId, actor);
        // Follow album deletion's lock order. The system album can never be a link target.
        albums.lockNamedAlbum(request.albumId(), collectionId).orElseThrow(DuplicateService::stale);
        Memory memory =
                memories.lockForMembershipChange(collectionId, request.memoryId())
                        .orElseThrow(DuplicateService::stale);
        boolean valid =
                Boolean.TRUE.equals(
                        db.queryForObject(
                                """
            select count(*)=:count and count(case when id=:assetId and sha256 is not null then 1 end)=1
            from memory_assets where memory_id=:memoryId and status='READY'
            """,
                                Map.of(
                                        "count",
                                        request.assetCount(),
                                        "assetId",
                                        request.assetId(),
                                        "memoryId",
                                        request.memoryId()),
                                Boolean.class));
        if (!valid) throw stale();
        memory.addAlbum(request.albumId(), albumService.noAlbumId(collectionId));
    }

    private static ResponseStatusException stale() {
        return new ResponseStatusException(HttpStatus.CONFLICT);
    }
}
