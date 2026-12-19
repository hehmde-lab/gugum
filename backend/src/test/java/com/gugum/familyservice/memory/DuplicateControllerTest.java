package com.gugum.familyservice.memory;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.Mockito.doAnswer;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.gugum.familyservice.album.AlbumService;
import com.gugum.familyservice.collection.CollectionPermission;
import com.gugum.familyservice.collection.CollectionService;
import com.gugum.familyservice.collection.RequestActor;
import com.gugum.familyservice.media.MediaStorage;
import com.gugum.familyservice.security.UserRole;
import java.io.ByteArrayInputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.security.MessageDigest;
import java.time.Instant;
import java.util.Collections;
import java.util.HexFormat;
import java.util.List;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.test.context.support.WithMockUser;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.transaction.annotation.Transactional;

@SpringBootTest(
        properties =
                "spring.datasource.url=jdbc:h2:mem:duplicates;DB_CLOSE_DELAY=-1;MODE=PostgreSQL")
@ActiveProfiles("test")
@AutoConfigureMockMvc
@WithMockUser(username = "user@example.test", roles = "MEMBER")
@Transactional
class DuplicateControllerTest {
    static final RequestActor USER = new RequestActor("user@example.test", UserRole.MEMBER);
    @Autowired MockMvc mvc;
    @Autowired ObjectMapper json;
    @Autowired JdbcTemplate db;
    @Autowired MemoryService memories;
    @Autowired MemoryAssetRepository assets;
    @Autowired AlbumService albums;
    @Autowired CollectionService collections;
    @MockitoBean MediaStorage storage;
    @MockitoBean MediaPreviewService previews;

    @BeforeEach
    void consumeUploads() {
        doAnswer(
                        i -> {
                            InputStream input = i.getArgument(1);
                            input.read();
                            input.transferTo(OutputStream.nullOutputStream());
                            return null;
                        })
                .when(storage)
                .put(any(), any(), anyLong(), any());
    }

    private ResultActions postJson(long collection, String action, Object body) throws Exception {
        return mvc.perform(
                post("/api/collections/{id}/memories/duplicate-" + action, collection)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(body)));
    }

    private InitialUploadResponse upload(long collection, byte[] bytes) throws Exception {
        var draft =
                memories.initiateMemoryUpload(
                        collection,
                        new InitialUploadRequest(
                                "Original",
                                null,
                                0L,
                                "original.jpg",
                                "image/jpeg",
                                bytes.length,
                                Instant.parse("2019-04-08T03:39:18Z")),
                        USER);
        memories.upload(
                collection,
                draft.memoryId(),
                draft.assetId(),
                bytes.length,
                new ByteArrayInputStream(bytes),
                USER);
        return draft;
    }

    private DuplicateFile file(String id, byte[] bytes) throws Exception {
        return new DuplicateFile(
                id,
                bytes.length,
                HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes)));
    }

    @Test
    void duplicateCardsUseTheSameCameraDayAsTheViewer() throws Exception {
        byte[] bytes = UploadSampleTest.jpeg("2012:02:29 23:30:00", "      ");
        var draft = upload(1L, bytes);
        postJson(1, "matches", new MatchRequest(List.of(file("copy", bytes)), 0))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.matches[0].assetId").value(draft.assetId()))
                .andExpect(jsonPath("$.matches[0].capturedAt").value("2012-02-29T23:30:00Z"))
                .andExpect(jsonPath("$.matches[0].captureTimeUnzoned").value(true));
    }

    @Test
    void checksAllBytesAndBothUploadPathsWithoutDisclosingDigests() throws Exception {
        byte[] bytes = new byte[2_000_000];
        var original = upload(1L, bytes);
        var exact = file("renamed", bytes);
        bytes[1_000_000] = 1;
        var edited = file("edited", bytes);
        postJson(1, "candidates", new SizeRequest(List.of(10L, (long) bytes.length)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.sizes.length()").value(1))
                .andExpect(jsonPath("$.sizes[0]").value(bytes.length))
                .andExpect(jsonPath("$.incomplete").value(false));
        String response =
                postJson(1, "matches", new MatchRequest(List.of(edited, exact), 0))
                        .andExpect(status().isOk())
                        .andExpect(jsonPath("$.matches.length()").value(1))
                        .andExpect(jsonPath("$.matches[0].id").value("renamed"))
                        .andExpect(jsonPath("$.matches[0].albumIds[0]").value(0))
                        .andExpect(jsonPath("$.matches[0].assetId").value(original.assetId()))
                        .andExpect(
                                jsonPath("$.matches[0].fileModifiedAt")
                                        .value("2019-04-08T03:39:18Z"))
                        .andExpect(jsonPath("$.matches[0].assetCount").value(1))
                        .andExpect(jsonPath("$.hasMore").value(false))
                        .andReturn()
                        .getResponse()
                        .getContentAsString();
        assertThat(response).doesNotContain("sha256", "objectKey", exact.sha256());
        var text = memories.create(1L, 0L, "Text", null, USER);
        String asset =
                memories.initiateUpload(
                                1L,
                                text.id(),
                                new UploadRequest("new.jpg", "image/jpeg", bytes.length, null),
                                USER)
                        .assetId();
        var recheck = new RecheckRequest(List.of(original.assetId()), 0);
        postJson(1, "recheck", recheck).andExpect(jsonPath("$.matches").isEmpty());
        bytes[1_000_000] = 0;
        memories.upload(1L, text.id(), asset, bytes.length, new ByteArrayInputStream(bytes), USER);
        postJson(1, "recheck", recheck)
                .andExpect(jsonPath("$.matches[0].assetId").value(asset))
                .andExpect(jsonPath("$.matches[0].id").value(original.assetId()));
        memories.delete(1L, text.id(), USER);
        assets.flush();
        postJson(1, "recheck", recheck).andExpect(jsonPath("$.matches").isEmpty());
    }

    @Test
    void incompleteCoverageIsLimitedToActiveReadyAssetsAndFailedUploadKeepsNoDigest()
            throws Exception {
        var draft =
                memories.initiateMemoryUpload(
                        1L,
                        new InitialUploadRequest(
                                "Photo", null, 0L, "a.jpg", "image/jpeg", 4L, null),
                        USER);
        assertThatThrownBy(
                        () ->
                                memories.upload(
                                        1L,
                                        draft.memoryId(),
                                        draft.assetId(),
                                        4,
                                        new ByteArrayInputStream(new byte[2]),
                                        USER))
                .isInstanceOf(MemoryService.InvalidAssetStateException.class);
        assets.flush();
        assertThat(
                        db.queryForObject(
                                "select sha256 from memory_assets where id=?",
                                byte[].class,
                                draft.assetId()))
                .isNull();
        var sizes = new SizeRequest(List.of(4L));
        postJson(1, "candidates", sizes).andExpect(jsonPath("$.incomplete").value(false));
        var old = upload(1L, new byte[4]);
        db.update("update memory_assets set sha256=null where id=?", old.assetId());
        postJson(1, "candidates", sizes).andExpect(jsonPath("$.incomplete").value(true));
    }

    @Test
    void linkingRequiresAReviewedAssetCountAndANamedAlbumAndIsIdempotent() throws Exception {
        var source = upload(1L, new byte[4]);
        long target = albums.create(1L, "Destination", null, USER).id();
        var link = new LinkRequest(source.memoryId(), source.assetId(), target, 1);
        postJson(1, "link", link).andExpect(status().isNoContent());
        postJson(1, "link", link).andExpect(status().isNoContent());
        postJson(1, "link", new LinkRequest(source.memoryId(), source.assetId(), 0, 1))
                .andExpect(status().isBadRequest());
        postJson(
                        1,
                        "link",
                        new LinkRequest(
                                source.memoryId(), source.assetId(), albums.noAlbumId(1L), 1))
                .andExpect(status().isConflict());
        long other = albums.create(1L, "Second", null, USER).id();
        postJson(1, "link", new LinkRequest(source.memoryId(), source.assetId(), other, 2))
                .andExpect(status().isConflict());
        postJson(1, "link", new LinkRequest(source.memoryId(), "stale", other, 1))
                .andExpect(status().isConflict());
        assertThat(memories.get(1L, source.memoryId(), USER).albumIds()).containsExactly(target);
        assertThat(assets.count()).isEqualTo(1);
    }

    @Test
    void noInformationAcrossCollectionsOrForViewers() throws Exception {
        var other = new RequestActor("owner@example.test", UserRole.OWNER);
        var privateId = collections.create("Private", null, other).id();
        long privateAlbum = albums.create(privateId, "Private", null, other).id();
        var source = upload(1L, new byte[5]);
        long second = collections.create("My other collection", null, USER).id();
        var local = upload(second, new byte[5]);
        var request = new MatchRequest(List.of(file("f", new byte[5])), 0);
        postJson(1, "matches", request).andExpect(jsonPath("$.matches.length()").value(1));
        postJson(1, "recheck", new RecheckRequest(List.of(local.assetId()), 0))
                .andExpect(jsonPath("$.matches").isEmpty());
        var link = new LinkRequest(source.memoryId(), source.assetId(), privateAlbum, 1);
        postJson(1, "link", link).andExpect(status().isConflict());
        postJson(privateId, "matches", request).andExpect(status().isForbidden());
        collections.grantRole(privateId, UserRole.MEMBER, CollectionPermission.VIEW, other);
        postJson(privateId, "candidates", new SizeRequest(List.of(5L)))
                .andExpect(status().isForbidden());
        postJson(privateId, "matches", request).andExpect(status().isForbidden());
        postJson(privateId, "recheck", new RecheckRequest(List.of(local.assetId()), 0))
                .andExpect(status().isForbidden());
        postJson(privateId, "link", link).andExpect(status().isForbidden());
        assertThat(memories.get(1L, source.memoryId(), USER).albumIds()).containsExactly(0L);
    }

    @Test
    void pagesAllMatchesAndRejectsLinkingOnlyOneAssetOfAMultiAssetMemory() throws Exception {
        var source = upload(1L, new byte[8]);
        for (int i = 0; i < 100; i++) {
            String key = "copy-" + i;
            db.update(
                    """
                insert into memory_assets(id,memory_id,object_key,original_filename,content_type,
                                          expected_size_bytes,uploaded_size_bytes,status,sha256)
                select ?,memory_id,?,original_filename,content_type,expected_size_bytes,uploaded_size_bytes,status,sha256
                from memory_assets where id=?
                """,
                    key,
                    key,
                    source.assetId());
        }
        var files = List.of(file("file", new byte[8]));
        postJson(1, "matches", new MatchRequest(files, 0))
                .andExpect(jsonPath("$.hasMore").value(true))
                .andExpect(jsonPath("$.matches[0].assetCount").value(101))
                .andExpect(jsonPath("$.matches.length()").value(100));
        postJson(1, "matches", new MatchRequest(files, 1))
                .andExpect(jsonPath("$.hasMore").value(false))
                .andExpect(jsonPath("$.matches.length()").value(1));
        long target = albums.create(1L, "Destination", null, USER).id();
        postJson(1, "link", new LinkRequest(source.memoryId(), source.assetId(), target, 1))
                .andExpect(status().isConflict());
        postJson(1, "link", new LinkRequest(source.memoryId(), source.assetId(), target, 101))
                .andExpect(status().isNoContent());
    }

    @Test
    void invalidFingerprintsAndOversizedQueriesAreRejected() throws Exception {
        postJson(1, "matches", new MatchRequest(List.of(new DuplicateFile("id", 4, "oops")), 0))
                .andExpect(status().isBadRequest());
        postJson(1, "matches", new MatchRequest(List.of(file("id", new byte[3])), -1))
                .andExpect(status().isBadRequest());
        postJson(1, "candidates", new SizeRequest(Collections.nCopies(101, 1L)))
                .andExpect(status().isBadRequest());
        postJson(1, "recheck", new RecheckRequest(List.of("x".repeat(65536)), 0))
                .andExpect(status().isPayloadTooLarge());
    }
}
