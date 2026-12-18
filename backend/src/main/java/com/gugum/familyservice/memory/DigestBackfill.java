package com.gugum.familyservice.memory;

import com.gugum.familyservice.media.MediaStorage;
import jakarta.annotation.PreDestroy;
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

/** Claim one original at a time without holding database connections during storage reads. */
@Service
@Profile("!test")
final class DigestBackfill {
    private static final Logger LOG = LoggerFactory.getLogger(DigestBackfill.class);
    private static final String ELIGIBLE =
            """
            status = 'READY' and sha256 is null and digest_failures < 3
            and (digest_retry_at is null or digest_retry_at <= ?)
            """;
    private static final String UNCHANGED =
            """
            where id = ? and object_key = ? and coalesce(uploaded_size_bytes,expected_size_bytes) = ?
              and status = 'READY' and sha256 is null
              and exists (select 1 from memories m where m.id = memory_assets.memory_id
                          and m.deleted_at is null)
            """;

    private record Original(String id, String key, long size) {}

    private final JdbcTemplate db;
    private final MediaStorage storage;
    private final AtomicBoolean running = new AtomicBoolean();
    private final ExecutorService worker =
            Executors.newSingleThreadExecutor(Thread.ofVirtual().name("gugum-digest").factory());

    DigestBackfill(JdbcTemplate db, MediaStorage storage) {
        this.db = db;
        this.storage = storage;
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
                        select a.id, a.object_key, coalesce(a.uploaded_size_bytes,a.expected_size_bytes)
                        from memory_assets a join memories m on m.id = a.memory_id
                        where m.deleted_at is null and
                        """
                                + ELIGIBLE
                                + " order by a.id limit 8",
                        (row, n) ->
                                new Original(row.getString(1), row.getString(2), row.getLong(3)),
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

        byte[] hash;
        try (var input = storage.open(file.key())) {
            hash = hash(input, file.size());
        } catch (IOException | RuntimeException failure) {
            if (Thread.currentThread().isInterrupted()) return;
            db.update(
                    "update memory_assets set digest_failures = digest_failures + 1 "
                            + UNCHANGED
                            + " and digest_retry_at = ?",
                    file.id(),
                    file.key(),
                    file.size(),
                    lease);
            LOG.warn("Unable to fingerprint a stored original");
            return;
        }
        db.update(
                "update memory_assets set sha256 = ?, digest_retry_at = null, digest_failures = 0 "
                        + UNCHANGED
                        + " and digest_retry_at = ?",
                hash,
                file.id(),
                file.key(),
                file.size(),
                lease);
    }

    private static byte[] hash(InputStream input, long remaining) throws IOException {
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
        }
        if (remaining != 0) throw new IOException();
        return digest.digest();
    }
}
