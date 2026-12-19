package com.gugum.familyservice.memory;

import com.gugum.familyservice.media.MediaStorage;
import jakarta.annotation.PreDestroy;
import jakarta.persistence.EntityManager;
import java.io.IOException;
import java.io.InputStream;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.sql.Timestamp;
import java.time.Duration;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.annotation.Profile;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;

/** Claim one original at a time without holding database connections during storage reads. */
@Service
@Profile("!test")
final class DigestBackfill {
    private static final Logger LOG = LoggerFactory.getLogger(DigestBackfill.class);
    private static final String NEEDED =
            """
            status = 'READY' and (sha256 is null or
                (not capture_checked and captured_at is null and content_type like 'image/%'))
            """;
    private static final String ELIGIBLE =
            NEEDED
                    + """
            and digest_failures < 3
            and (digest_retry_at is null or digest_retry_at <= ?)
            """;
    private static final String UNCHANGED =
            """
            where id = ? and object_key = ? and coalesce(uploaded_size_bytes,expected_size_bytes) = ?
              and exists (select 1 from memories m where m.id = memory_assets.memory_id
                          and m.deleted_at is null)
            """;

    private record Original(String id, String key, long size, long memoryId, boolean needsDigest) {}

    private record Result(byte[] hash, CaptureMetadata metadata) {}

    private final JdbcTemplate db;
    private final MediaStorage storage;
    private final TransactionTemplate transactions;
    private final EntityManager entities;
    private final AtomicBoolean running = new AtomicBoolean();
    private final ExecutorService worker =
            Executors.newSingleThreadExecutor(Thread.ofVirtual().name("gugum-digest").factory());

    DigestBackfill(
            JdbcTemplate db,
            MediaStorage storage,
            TransactionTemplate transactions,
            EntityManager entities) {
        this.db = db;
        this.storage = storage;
        this.transactions = transactions;
        this.entities = entities;
    }

    @Scheduled(fixedDelayString = "${app.media.digest.interval-ms:30000}")
    void schedule() {
        if (!running.compareAndSet(false, true)) return;
        worker.execute(
                () -> {
                    try {
                        processBatch();
                    } catch (RuntimeException failure) {
                        LOG.warn("Unable to complete digest backfill batch");
                    } finally {
                        running.set(false);
                    }
                });
    }

    @PreDestroy
    void stop() {
        worker.shutdownNow();
    }

    void processBatch() {
        var originals =
                db.query(
                        """
                        select a.id, a.object_key, coalesce(a.uploaded_size_bytes,a.expected_size_bytes),
                            a.memory_id, a.sha256 is null
                        from memory_assets a
                        where exists (select 1 from memories m where m.id = a.memory_id
                            and m.deleted_at is null) and
                        """
                                + ELIGIBLE
                                + " order by a.id limit 8",
                        (row, n) ->
                                new Original(
                                        row.getString(1),
                                        row.getString(2),
                                        row.getLong(3),
                                        row.getLong(4),
                                        row.getBoolean(5)),
                        Timestamp.from(Instant.now()));
        for (var original : originals) {
            if (Thread.currentThread().isInterrupted()) return;
            process(original);
        }
    }

    private void process(Original file) {
        // A crashed worker leaves a temporary lease. Another instance can resume after expiry.
        Instant now = Instant.now().truncatedTo(ChronoUnit.MICROS);
        Timestamp lease = Timestamp.from(now.plus(Duration.ofHours(1)));
        if (db.update(
                        "update memory_assets set digest_retry_at = ? "
                                + UNCHANGED
                                + " and "
                                + ELIGIBLE,
                        lease,
                        file.id(),
                        file.key(),
                        file.size(),
                        Timestamp.from(now))
                == 0) return;

        Result result;
        try (var input = storage.open(file.key())) {
            result = read(input, file);
        } catch (IOException | RuntimeException failure) {
            if (Thread.currentThread().isInterrupted()) return;
            db.update(
                    "update memory_assets set digest_failures = digest_failures + 1 "
                            + UNCHANGED
                            + " and digest_retry_at = ? and "
                            + NEEDED,
                    file.id(),
                    file.key(),
                    file.size(),
                    lease);
            LOG.warn("Unable to read a stored original for backfill");
            return;
        }
        transactions.executeWithoutResult(status -> save(file, lease, result));
    }

    private void save(Original file, Timestamp lease, Result result) {
        var metadata = result.metadata();
        boolean dated = metadata != null && metadata.capturedAt() != null;
        // Match the memory-before-asset lock order of trash and upload.
        if (dated
                && db.queryForList(
                                "select id from memories where id = ? and deleted_at is null for update",
                                Long.class,
                                file.memoryId())
                        .isEmpty()) return;
        int updated =
                db.update(
                        """
                update memory_assets set sha256 = coalesce(sha256, ?), capture_checked = true,
                    digest_retry_at = null, digest_failures = 0
                """
                                + UNCHANGED
                                + " and digest_retry_at = ? and memory_id = ? and "
                                + NEEDED,
                        result.hash(),
                        file.id(),
                        file.key(),
                        file.size(),
                        lease,
                        file.memoryId());
        if (updated == 0 || !dated) return;
        // Use the same Instant mapping as new uploads, independent of the JVM time zone.
        var asset = entities.find(MemoryAsset.class, file.id());
        var old = asset.getMetadata();
        if (old != null && old.capturedAt() != null) return;
        asset.setMetadata(
                old == null
                        ? metadata
                        : new CaptureMetadata(
                                metadata.capturedAt(),
                                metadata.captureTimeUnzoned(),
                                old.width(),
                                old.height(),
                                old.durationMs(),
                                old.cameraMake(),
                                old.cameraModel()));
        // A later attachment must not reposition the memory.
        var first =
                db.queryForObject(
                        """
                select id from memory_assets where memory_id = ? and status = 'READY'
                order by created_at, id limit 1
            """,
                        String.class,
                        file.memoryId());
        if (file.id().equals(first)) {
            var memory = entities.find(Memory.class, file.memoryId());
            if (memory.getCapturedAt() == null) memory.setCaptureTime(metadata);
        }
    }

    private static Result read(InputStream input, Original file) throws IOException {
        if (!file.needsDigest()) {
            // Already fingerprinted images only need a bounded header read.
            int length = (int) Math.min(UploadSample.WINDOW, file.size());
            byte[] header = input.readNBytes(length);
            if (header.length != length) throw new IOException();
            var sample = new UploadSample(length);
            sample.accept(header, 0, length);
            return new Result(null, sample.extract());
        }
        long remaining = file.size();
        var sample = new UploadSample(remaining);
        MessageDigest digest;
        try {
            digest = MessageDigest.getInstance("SHA-256");
        } catch (NoSuchAlgorithmException impossible) {
            throw new IllegalStateException(impossible);
        }
        byte[] buffer = new byte[65536];
        for (int n; (n = input.read(buffer)) != -1; ) {
            if (Thread.currentThread().isInterrupted() || n > remaining) throw new IOException();
            remaining -= n;
            digest.update(buffer, 0, n);
            sample.accept(buffer, 0, n);
        }
        if (remaining != 0) throw new IOException();
        return new Result(digest.digest(), sample.extract());
    }
}
