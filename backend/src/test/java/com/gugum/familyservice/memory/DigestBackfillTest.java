package com.gugum.familyservice.memory;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.*;

import com.gugum.familyservice.media.MediaStorage;
import jakarta.persistence.EntityManager;
import java.io.ByteArrayInputStream;
import java.security.MessageDigest;
import java.time.Instant;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;

@SpringBootTest(
        properties =
                "spring.datasource.url=jdbc:h2:mem:digest_backfill;DB_CLOSE_DELAY=-1;MODE=PostgreSQL")
@ActiveProfiles("test")
@Transactional
class DigestBackfillTest {
    @Autowired JdbcTemplate db;
    @Autowired TransactionTemplate transactions;
    @Autowired MemoryRepository memories;
    @Autowired EntityManager entities;

    private final MediaStorage storage = mock(MediaStorage.class);
    private DigestBackfill backfill;

    @BeforeEach
    void setup() {
        backfill = new DigestBackfill(db, storage, transactions, entities);
        db.update(
                """
                insert into memories (id,collection_id,title,created_by_role) values
                (50601,1,'Photo','MEMBER'), (50602,1,'Trash','MEMBER')
                """);
        db.update("update memories set deleted_at = current_timestamp where id = 50602");
        db.update(
                """
                insert into memory_assets (id, memory_id, object_key, original_filename,
                    content_type, expected_size_bytes, status) values
                ('legacy',50601,'original','old.jpg','image/jpeg',3,'READY'),
                ('hidden',50602,'hidden','old.jpg','image/jpeg',3,'READY'),
                ('pending',50601,'pending','new.jpg','image/jpeg',3,'PENDING_UPLOAD')
                """);
    }

    @Test
    void recoversCaptureDateWithOrWithoutAnExistingDigest() {
        var jpeg = UploadSampleTest.jpeg("2018:05:02 09:08:07", "      ");
        db.update(
                "update memory_assets set expected_size_bytes = ? where status = 'READY'",
                jpeg.length);
        db.update("update memory_assets set sha256 = ? where id = 'hidden'", new byte[32]);
        when(storage.open(anyString())).thenAnswer(call -> new ByteArrayInputStream(jpeg));
        backfill.processBatch();
        verify(storage, never()).open("hidden");
        db.update("update memories set deleted_at = null where id = 50602");
        backfill.processBatch();
        backfill.processBatch();
        verify(storage).open("original");
        verify(storage).open("hidden");
        verifyNoMoreInteractions(storage);
        assertThat(digest("hidden")).isEqualTo(new byte[32]);
        entities.flush();
        entities.clear();
        var expected = Instant.parse("2018-05-02T09:08:07Z");
        for (long id : new long[] {50601, 50602}) {
            var memory = memories.findById(id).orElseThrow();
            assertThat(memory.getCapturedAt()).isEqualTo(expected);
            assertThat(memory.getCaptureTimeUnzoned()).isTrue();
        }
        for (String id : new String[] {"legacy", "hidden"}) {
            var metadata = entities.find(MemoryAsset.class, id).getMetadata();
            assertThat(metadata.capturedAt()).isEqualTo(expected);
            assertThat(metadata.captureTimeUnzoned()).isTrue();
        }
    }

    @Test
    void boundedHeaderScanLeavesAnUndatedOriginalInPlaceWhenAnotherAttachmentHasADate() {
        byte[] jpeg = UploadSampleTest.jpeg("2019:12:31 22:33:44", "+01:00");
        db.update(
                """
            update memory_assets set sha256 = ?, expected_size_bytes = ?, created_at = timestamp '2018-01-01 00:00:00'
            where id = 'legacy'
            """,
                new byte[32],
                6_000_000);
        db.update(
                "update memory_assets set status = 'READY', expected_size_bytes = ? where id = 'pending'",
                jpeg.length);
        var input = new ByteArrayInputStream(new byte[UploadSample.WINDOW * 2]);
        when(storage.open("original")).thenReturn(input);
        when(storage.open("pending")).thenReturn(new ByteArrayInputStream(jpeg));
        backfill.processBatch();
        backfill.processBatch();
        verify(storage).open("original");
        verify(storage).open("pending");
        verifyNoMoreInteractions(storage);
        assertThat(input.available()).isEqualTo(UploadSample.WINDOW);
        entities.flush();
        entities.clear();
        assertThat(memories.findById(50601L).orElseThrow().getCapturedAt()).isNull();
        assertThat(entities.find(MemoryAsset.class, "pending").getMetadata().capturedAt())
                .isEqualTo(Instant.parse("2019-12-31T21:33:44Z"));
    }

    @Test
    void readsOriginalOnlyOnceAndPicksUpRestoredFiles() throws Exception {
        byte[] original = new byte[2_000_001];
        original[1_000_000] = 42;
        db.update(
                "update memory_assets set uploaded_size_bytes = ? where id = 'legacy'",
                original.length);
        when(storage.open("original")).thenReturn(new ByteArrayInputStream(original));
        backfill.processBatch();
        assertThat(digest("legacy"))
                .isEqualTo(MessageDigest.getInstance("SHA-256").digest(original));
        verify(storage).open("original");
        verifyNoMoreInteractions(storage);

        db.update("update memories set deleted_at = null where id = 50602");
        when(storage.open("hidden")).thenReturn(new ByteArrayInputStream(new byte[3]));
        backfill.processBatch();
        assertThat(digest("hidden")).hasSize(32);
        verify(storage).open("hidden");
        verifyNoMoreInteractions(storage);
    }

    @Test
    void limitsEachPassAndResumesWithoutReadingCompletedAssets() {
        for (int i = 0; i < 9; i++) {
            String key = "batch" + i;
            db.update(
                    """
                    insert into memory_assets (id,memory_id,object_key,original_filename,
                        content_type,expected_size_bytes,status)
                    values (?,50601,?,'old.jpg','image/jpeg',3,'READY')
                    """,
                    key,
                    key);
        }
        when(storage.open(anyString())).thenAnswer(call -> new ByteArrayInputStream(new byte[3]));
        backfill.processBatch();
        verify(storage, times(8)).open(anyString());
        assertThat(digest("batch8")).isNull();
        backfill.processBatch();
        verify(storage, times(10)).open(anyString());
        assertThat(digest("batch8")).hasSize(32);
        assertThat(digest("legacy")).hasSize(32);
    }

    @Test
    void rejectedReadsBackOffAndStopAfterThreeFailures() {
        when(storage.open("original"))
                .thenReturn(new ByteArrayInputStream(new byte[2]))
                .thenReturn(new ByteArrayInputStream(new byte[4]))
                .thenThrow(new IllegalStateException("offline"));
        for (int i = 0; i < 4; i++) {
            backfill.processBatch();
            backfill.processBatch();
            assertThat(digest("legacy")).isNull();
            db.update("update memory_assets set digest_retry_at = null where id = 'legacy'");
        }
        verify(storage, times(3)).open("original");
    }

    @Test
    void rechecksObjectAndParentAfterReadingAndExcludesConcurrentWorkers() {
        when(storage.open("original"))
                .thenAnswer(
                        call -> {
                            new DigestBackfill(db, storage, transactions, entities).processBatch();
                            db.update(
                                    "update memory_assets set object_key = 'changed' where id = 'legacy'");
                            return new ByteArrayInputStream(new byte[3]);
                        });
        backfill.processBatch();
        verify(storage).open("original");
        assertThat(digest("legacy")).isNull();

        db.update("update memory_assets set digest_retry_at = null where id = 'legacy'");
        when(storage.open("changed"))
                .thenAnswer(
                        call -> {
                            db.update(
                                    "update memories set deleted_at = current_timestamp where id = 50601");
                            return new ByteArrayInputStream(new byte[3]);
                        });
        backfill.processBatch();
        verify(storage).open("changed");
        assertThat(digest("legacy")).isNull();
    }

    private byte[] digest(String id) {
        return db.queryForObject("select sha256 from memory_assets where id = ?", byte[].class, id);
    }
}
