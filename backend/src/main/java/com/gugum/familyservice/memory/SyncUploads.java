package com.gugum.familyservice.memory;

import com.gugum.familyservice.collection.RequestActor;
import com.gugum.familyservice.media.MediaStorage;
import jakarta.validation.constraints.*;
import java.io.IOException;
import java.io.InputStream;
import java.time.Instant;
import java.util.UUID;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;

@Service
class SyncUploads {
    record Upload(
            @Positive long revision,
            @NotNull UUID requestId,
            @NotBlank @Size(max = 255) @Pattern(regexp = "[^/\\\\\\p{Cntrl}]+") String fileName,
            @NotBlank @Size(max = 100) String contentType,
            @Positive long sizeBytes) {}

    record Receipt(UUID requestId, String status, Long memoryId) {}

    private record Attempt(Upload upload, Receipt receipt) {}

    private record Match(long memory, String asset) {}

    private final SyncAssignments assignments;
    private final JdbcTemplate db;
    private final TransactionTemplate tx;
    private final MemoryService service;
    private final MemoryRepository memories;
    private final MemoryAssetRepository assets;
    private final MediaStorage storage;
    private final MediaPreviewService previews;
    private final long maxSize;

    SyncUploads(
            SyncAssignments assignments,
            JdbcTemplate db,
            TransactionTemplate tx,
            MemoryService service,
            MemoryRepository memories,
            MemoryAssetRepository assets,
            MediaStorage storage,
            MediaPreviewService previews,
            @Value("${app.media.max-upload-bytes}") long maxSize) {
        this.assignments = assignments;
        this.db = db;
        this.tx = tx;
        this.service = service;
        this.memories = memories;
        this.assets = assets;
        this.storage = storage;
        this.previews = previews;
        this.maxSize = maxSize;
    }

    @Transactional
    public Receipt start(RequestActor actor, UUID id, Upload upload) {
        var target = assignments.destination(actor, id, upload.revision());
        if (upload.sizeBytes() > maxSize)
            throw new ResponseStatusException(HttpStatus.PAYLOAD_TOO_LARGE);
        if (!upload.contentType().matches("image/(jpeg|png|webp|heic|heif|avif|gif)"))
            throw new ResponseStatusException(HttpStatus.UNSUPPORTED_MEDIA_TYPE);
        Attempt previous = find(id, upload.requestId());
        if (previous != null) {
            if (!previous.upload().equals(upload)) throw SyncAssignments.conflict();
            return previous.receipt();
        }
        db.update(
                "insert into sync_receipts(assignment_id,request_id,revision,destination_id,filename,content_type,size_bytes) values(?,?,?,?,?,?,?)",
                id,
                upload.requestId(),
                upload.revision(),
                target.albumId(),
                upload.fileName(),
                upload.contentType(),
                upload.sizeBytes());
        return new Receipt(upload.requestId(), "PENDING", null);
    }

    private Attempt find(UUID id, UUID request) {
        return db
                .query(
                        """
 select r.*,m.id as active_memory from sync_receipts r
 left join memory_albums ma on ma.memory_id=r.memory_id and ma.album_id=r.destination_id
 left join memories m on m.id=ma.memory_id and m.deleted_at is null
 where r.assignment_id=? and r.request_id=?
 """,
                        (r, n) -> {
                            Long memory = r.getObject("active_memory", Long.class);
                            String status =
                                    r.getTimestamp("completed_at") == null
                                            ? "PENDING"
                                            : memory == null ? "SUPPRESSED" : "READY";
                            return new Attempt(
                                    new Upload(
                                            r.getLong("revision"),
                                            request,
                                            r.getString("filename"),
                                            r.getString("content_type"),
                                            r.getLong("size_bytes")),
                                    new Receipt(request, status, memory));
                        },
                        id,
                        request)
                .stream()
                .findFirst()
                .orElse(null);
    }

    Receipt put(RequestActor actor, UUID id, UUID request, long size, InputStream input)
            throws IOException {
        String key = "families/single/sync/" + UUID.randomUUID();
        var attempt =
                tx.execute(
                        status -> {
                            var row = find(id, request);
                            if (row == null)
                                throw new ResponseStatusException(HttpStatus.NOT_FOUND);
                            assignments.destination(actor, id, row.upload().revision());
                            if (size != row.upload().sizeBytes())
                                throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
                            if (row.receipt().status().equals("PENDING"))
                                db.update("insert into sync_staging(object_key) values(?)", key);
                            return row;
                        });
        if (!attempt.receipt().status().equals("PENDING")) return attempt.receipt();
        var result = service.streamPhoto(key, attempt.upload().contentType(), size, input);
        return tx.execute(status -> finish(actor, id, attempt.upload(), key, result));
    }

    // Serialize by owner only during commit. Retrying a deleted or moved item must never silently
    // recreate it.
    private Receipt finish(
            RequestActor actor,
            UUID id,
            Upload upload,
            String key,
            MemoryService.UploadedPhoto photo) {
        var target = assignments.destination(actor, id, upload.revision());
        var receipt = find(id, upload.requestId()).receipt();
        if (!receipt.status().equals("PENDING")) return receipt;
        var prior =
                db.query(
                        """
 select memory_id,asset_id from sync_receipts where destination_id=? and size_bytes=? and sha256=? limit 1
 """,
                        (r, n) -> new Match(r.getLong(1), r.getString(2)),
                        target.albumId(),
                        upload.sizeBytes(),
                        photo.digest());
        if (prior.isEmpty())
            prior =
                    db.query(
                            """
 select m.id,a.id from memory_assets a join memories m on a.memory_id=m.id
 join memory_albums ma on ma.memory_id=m.id
 where ma.album_id=? and m.collection_id=? and m.deleted_at is null and a.status='READY'
 and a.uploaded_size_bytes=? and a.sha256=? order by m.id,a.id limit 1
 """,
                            (r, n) -> new Match(r.getLong(1), r.getString(2)),
                            target.albumId(),
                            target.collectionId(),
                            upload.sizeBytes(),
                            photo.digest());
        Match match = prior.isEmpty() ? adopt(actor, target, upload, key, photo) : prior.getFirst();
        db.update(
                "update sync_receipts set sha256=?,memory_id=?,asset_id=?,completed_at=current_timestamp where assignment_id=? and request_id=?",
                photo.digest(),
                match.memory(),
                match.asset(),
                id,
                upload.requestId());
        db.update("update sync_assignments set last_import=current_timestamp where id=?", id);
        return find(id, upload.requestId()).receipt();
    }

    private Match adopt(
            RequestActor actor,
            SyncAssignments.Destination target,
            Upload upload,
            String key,
            MemoryService.UploadedPhoto photo) {
        if (db.update("delete from sync_staging where object_key=?", key) != 1)
            throw SyncAssignments.conflict();
        Memory memory =
                memories.save(
                        new Memory(
                                target.collectionId(),
                                target.albumId(),
                                upload.fileName(),
                                null,
                                actor.email(),
                                actor.role().name()));
        MemoryAsset asset =
                MemoryAsset.initialUpload(
                        memory.getId(),
                        upload.fileName(),
                        upload.contentType(),
                        upload.sizeBytes());
        asset.setMetadata(photo.metadata());
        memory.setInitialFileDates(asset);
        asset.setObjectKey(key);
        asset.markReady(upload.sizeBytes(), upload.contentType());
        assets.save(asset);
        assets.recordDigest(asset.getId(), photo.digest());
        org.springframework.transaction.support.TransactionSynchronizationManager
                .registerSynchronization(
                        new org.springframework.transaction.support.TransactionSynchronization() {
                            @Override
                            public void afterCommit() {
                                previews.enqueue(asset.getId());
                            }
                        });
        return new Match(memory.getId(), asset.getId());
    }

    // Uncommitted, duplicate and interrupted transfers retain cleanup ownership across process
    // death.
    @Scheduled(fixedDelayString = "${app.media.sync-cleanup-ms:900000}")
    public void cleanup() {
        for (String key :
                db.queryForList(
                        "select object_key from sync_staging where created_at<? order by created_at limit 50",
                        String.class,
                        java.sql.Timestamp.from(Instant.now().minusSeconds(7200)))) {
            tx.executeWithoutResult(
                    status -> {
                        if (db.update("delete from sync_staging where object_key=?", key) == 1)
                            storage.delete(key);
                    });
        }
    }
}
