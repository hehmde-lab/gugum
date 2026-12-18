package com.gugum.familyservice.memory;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.*;

import com.gugum.familyservice.media.MediaStorage;
import java.io.ByteArrayInputStream;
import java.security.MessageDigest;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.transaction.annotation.Transactional;

@SpringBootTest(
        properties =
                "spring.datasource.url=jdbc:h2:mem:digest_backfill;DB_CLOSE_DELAY=-1;MODE=PostgreSQL")
@ActiveProfiles("test")
@Transactional
class DigestBackfillTest {
    @Autowired JdbcTemplate db;

    private final MediaStorage storage = mock(MediaStorage.class);
    private DigestBackfill backfill;

    @BeforeEach
    void setup() {
        backfill = new DigestBackfill(db, storage);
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
                            new DigestBackfill(db, storage).processBatch();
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
