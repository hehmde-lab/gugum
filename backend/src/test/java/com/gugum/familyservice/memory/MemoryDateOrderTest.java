package com.gugum.familyservice.memory;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.gugum.familyservice.album.AlbumRepository;
import com.gugum.familyservice.collection.CollectionService;
import com.gugum.familyservice.collection.RequestActor;
import com.gugum.familyservice.security.UserRole;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.test.context.support.WithMockUser;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.annotation.Transactional;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
@Transactional
class MemoryDateOrderTest {
    @Autowired JdbcTemplate db;
    @Autowired MemoryService service;
    @Autowired AlbumRepository albums;
    @Autowired CollectionService collections;
    @Autowired MockMvc mvc;

    @Test
    @WithMockUser(username = "member@example.test", roles = "MEMBER")
    void dateBoundsUseAllVisibleMemoriesAcrossAlbumsAndPreserveCameraDays() throws Exception {
        var actor = new RequestActor("member@example.test", UserRole.MEMBER);
        var id = collections.create("Calendar", null, actor).id();
        String path = "/api/collections/" + id + "/memories/date-bounds";
        db.update(
                "insert into collection_access_grants(collection_id,user_email,permission)"
                        + " values(?, 'viewer@example.test', 'VIEW')",
                id);
        service.initiateMemoryUpload(
                id,
                new InitialUploadRequest("Draft", null, 0L, "pending.jpg", "image/jpeg", 10, null),
                actor);
        var hidden = service.create(id, 0L, "Deleted", null, actor).id();
        service.delete(id, hidden, actor);
        mvc.perform(get(path))
                .andExpect(status().isOk())
                .andExpect(content().json("{\"from\":null,\"to\":null}"));
        mvc.perform(get(path + "?zone=Unknown")).andExpect(status().isBadRequest());

        var photo = service.create(id, 0L, "Photo", null, actor).id();
        db.update(
                "update memories set captured_at=?, capture_time_unzoned=true where id=?",
                Timestamp.from(Instant.parse("2020-02-29T00:10:00Z")),
                photo);
        mvc.perform(get(path + "?zone=America/New_York"))
                .andExpect(content().json("{\"from\":\"2020-02-29\",\"to\":\"2020-02-29\"}"));
        db.update(
                "insert into albums(id,collection_id,name,created_by_email) values (9012,?,'Other',?)",
                id,
                actor.email());
        var text = service.create(id, 9012L, "Text", null, actor).id();
        db.update(
                "update memories set created_at=? where id=?",
                Timestamp.from(Instant.parse("2024-03-11T03:59:59Z")),
                text);
        var viewer = user("viewer@example.test").roles("MEMBER");
        mvc.perform(get(path + "?zone=America/New_York&albumId=0&from=2024-01-01").with(viewer))
                .andExpect(status().isOk())
                .andExpect(content().json("{\"from\":\"2020-02-29\",\"to\":\"2024-03-10\"}"));
        mvc.perform(get(path))
                .andExpect(content().json("{\"from\":\"2020-02-29\",\"to\":\"2024-03-11\"}"));
        mvc.perform(get(path).with(user("outsider@example.test").roles("MEMBER")))
                .andExpect(status().isForbidden());
    }

    @Test
    void tiedCaptureAndFileDatesAndTextFallbackStayInOrderAcrossPageBoundaries() {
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

        db.update(
                "update memories set captured_at=null, file_modified_at='2020-01-01' where id=902");
        db.update("update memories set file_modified_at='2025-03-01' where id=904");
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
