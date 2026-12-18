package com.gugum.familyservice.memory;

import static org.assertj.core.api.Assertions.assertThat;

import com.gugum.familyservice.album.AlbumRepository;
import com.gugum.familyservice.collection.RequestActor;
import com.gugum.familyservice.security.UserRole;
import java.sql.Timestamp;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.transaction.annotation.Transactional;

@SpringBootTest
@ActiveProfiles("test")
@Transactional
class MemoryDateOrderTest {
    @Autowired JdbcTemplate db;
    @Autowired MemoryService service;
    @Autowired AlbumRepository albums;

    @Test
    void tiedCaptureDatesAndTextFallbackStayInOrderAcrossPageBoundaries() {
        var actor = new RequestActor("member@example.test", UserRole.MEMBER);
        db.update(
                """
                insert into albums(id, collection_id, name, created_by_email)
                values (9001, 1, 'Dates', 'member@example.test')
                """);
        db.update(
                """
                insert into memories(id, collection_id, title, created_by_role, created_at, captured_at) values
                (901, 1, 'Text', 'MEMBER', '2010-01-01', null),
                (902, 1, 'First', 'MEMBER', '2026-01-01', '2020-01-01'),
                (903, 1, 'Second', 'MEMBER', '2025-01-01', '2020-01-01'),
                (904, 1, 'Oldest', 'MEMBER', '2026-02-01', '1999-01-01')
                """);
        db.update(
                """
                insert into memory_albums(memory_id, album_id)
                values (901, 9001), (902, 9001), (903, 9001), (904, 9001)
                """);
        db.update(
                """
                insert into memory_assets(id, memory_id, object_key, original_filename, content_type,
                                          expected_size_bytes, status, created_at)
                select id, memory_id, id, 'photo.jpg', 'image/jpeg', 10, 'READY', timestamp '2026-01-01 00:00:00'
                from (values ('a',902), ('c',903), ('b',903), ('d',904)) files(id,memory_id)
                """);

        assertThat(service.selectionIds(1L, 9001L, actor)).containsExactly(903L, 902L, 901L, 904L);
        var latest = service.latest(1L, 9001L, actor);
        assertThat(latest).extracting(MemoryResponse::id).containsExactly(903L, 902L, 901L, 904L);
        assertThat(latest.getFirst().capturedAt())
                .isEqualTo(Timestamp.valueOf("2020-01-01 00:00:00").toInstant());
        assertThat(latest.getFirst().createdAt())
                .isEqualTo(Timestamp.valueOf("2025-01-01 00:00:00").toInstant());
        assertThat(albums.findReadyPreviewsForAlbumIds(List.of(9001L)))
                .extracting(AlbumRepository.AlbumPreviewProjection::getId)
                .containsExactly("b", "c", "a", "d");

        String cursor = null;
        for (String expected : new String[] {"b", "c", "a", null, "d"}) {
            var page = service.previews(1L, 9001L, MemoryPreviewMediaType.ALL, cursor, 1, actor);
            assertThat(page.items()).hasSize(1);
            assertThat(page.items().getFirst().assetId()).isEqualTo(expected);
            cursor = page.nextCursor();
        }
        assertThat(cursor).isNull();
    }
}
