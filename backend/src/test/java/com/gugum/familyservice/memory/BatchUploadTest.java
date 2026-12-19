package com.gugum.familyservice.memory;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.doThrow;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.gugum.familyservice.album.AlbumService;
import com.gugum.familyservice.collection.CollectionService;
import com.gugum.familyservice.collection.RequestActor;
import com.gugum.familyservice.media.MediaStorage;
import com.gugum.familyservice.media.S3MediaStorage.MediaStorageException;
import com.gugum.familyservice.security.UserRole;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.time.Instant;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.security.test.context.support.WithMockUser;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.context.bean.override.mockito.MockitoSpyBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.annotation.Transactional;

@SpringBootTest(
        properties =
                "spring.datasource.url=jdbc:h2:mem:batch_upload;DB_CLOSE_DELAY=-1;MODE=PostgreSQL")
@ActiveProfiles("test")
@AutoConfigureMockMvc
@WithMockUser(username = "member@example.test", roles = "MEMBER")
class BatchUploadTest {
    private static final String UPLOADS = "/api/collections/{id}/memories/uploads";
    private static final String REQUEST =
            """
            {"title":"Batch","albumId":0,"filename":"photo.jpg","contentType":"image/jpeg","sizeBytes":3}
            """;
    private static final RequestActor USER =
            new RequestActor("member@example.test", UserRole.MEMBER);
    @Autowired MemoryService memories;
    @Autowired MemoryRepository repository;
    @Autowired AlbumService albums;
    @Autowired CollectionService collections;
    @Autowired MockMvc mvc;
    @Autowired ObjectMapper json;
    @MockitoSpyBean MemoryAssetRepository assets;
    @MockitoBean MediaStorage storage;
    @MockitoBean MediaPreviewService previews;

    @Test
    void rejectedRequestsNeverCreateTextOnlyMemories() throws Exception {
        long privateId =
                collections
                        .create(
                                "Private",
                                null,
                                new RequestActor("other@example.test", UserRole.OWNER))
                        .id();
        long memoryCount = repository.count();
        long assetCount = assets.count();
        mvc.perform(
                        post(UPLOADS, 1L)
                                .contentType(MediaType.APPLICATION_JSON)
                                .content(REQUEST.replace("photo.jpg", "")))
                .andExpect(status().isBadRequest());
        mvc.perform(
                        post(UPLOADS, 1L)
                                .contentType(MediaType.APPLICATION_JSON)
                                .content(REQUEST.replace(":3", ":5368709121")))
                .andExpect(status().isConflict());
        mvc.perform(
                        post(UPLOADS, 1L)
                                .contentType(MediaType.APPLICATION_JSON)
                                .content(REQUEST.replace("image/jpeg", "text/plain")))
                .andExpect(status().isConflict());
        mvc.perform(
                        post(UPLOADS, privateId)
                                .contentType(MediaType.APPLICATION_JSON)
                                .content(REQUEST))
                .andExpect(status().isForbidden());
        assertThat(repository.count()).isEqualTo(memoryCount);
        assertThat(assets.count()).isEqualTo(assetCount);
    }

    @Test
    void failedAssetWriteRollsBackTheMemory() {
        long memoryCount = repository.count();
        doThrow(new IllegalStateException("asset failure"))
                .when(assets)
                .save(any(MemoryAsset.class));
        assertThatThrownBy(this::startUpload).hasRootCauseMessage("asset failure");
        assertThat(repository.count()).isEqualTo(memoryCount);
    }

    private JsonNode startUpload() throws Exception {
        return json.readTree(
                mvc.perform(
                                post(UPLOADS, 1L)
                                        .contentType(MediaType.APPLICATION_JSON)
                                        .content(REQUEST))
                        .andExpect(status().isCreated())
                        .andReturn()
                        .getResponse()
                        .getContentAsByteArray());
    }

    @Test
    void uncommittedDraftIsPrivateAndOnlyItsStaleMetadataExpires() throws Exception {
        JsonNode upload = startUpload();
        long id = upload.required("memoryId").asLong();
        String asset = upload.required("assetId").asText();
        assertThatThrownBy(() -> memories.get(1L, id, USER))
                .isInstanceOf(MemoryService.MemoryNotFoundException.class);
        assertThatThrownBy(() -> memories.update(1L, id, "changed", null, USER))
                .isInstanceOf(MemoryService.MemoryNotFoundException.class);
        assertThatThrownBy(() -> initiate(id))
                .isInstanceOf(MemoryService.MemoryNotFoundException.class);
        assertThatThrownBy(() -> memories.delete(1L, id, USER))
                .isInstanceOf(MemoryService.MemoryNotFoundException.class);
        memories.expirePendingUpload(asset, id, Instant.now().minusSeconds(86400));
        assertThat(repository.existsById(id)).isTrue();
        memories.expirePendingUpload(asset, id, Instant.now().plusSeconds(1));
        assertThat(assets.existsById(asset)).isFalse();
        assertThat(repository.existsById(id)).isFalse();
        org.mockito.Mockito.verifyNoInteractions(storage);
    }

    @Test
    @Transactional
    void cleanupPreservesTextWithPendingAttachmentAndDraftWithOtherAssets() throws Exception {
        long text = create("Existing");
        String attachment = initiate(text);
        assertThat(memories.selectionIds(1L, null, USER)).contains(text);
        assertTextPreview(text);
        Instant cutoff = Instant.now().plusSeconds(1);
        memories.expirePendingUpload(attachment, text, cutoff);
        assertThat(repository.existsById(text)).isTrue();
        assertTextPreview(text);
        JsonNode upload = startUpload();
        long id = upload.required("memoryId").asLong();
        String asset = upload.required("assetId").asText();
        assets.save(new MemoryAsset(id, "other.jpg", "image/jpeg", 3L));
        memories.expirePendingUpload(asset, id, cutoff);
        assertThat(assets.existsById(asset)).isTrue();
        assertThat(repository.existsById(id)).isTrue();
    }

    private void assertTextPreview(long id) {
        assertThat(memories.previews(1L, null, null, null, 10, USER).items())
                .filteredOn(item -> item.memory().id() == id)
                .singleElement()
                .satisfies(item -> assertThat(item.assetId()).isNull());
        assertThat(
                        memories.previews(1L, null, MemoryPreviewMediaType.IMAGE, null, 10, USER)
                                .items())
                .noneMatch(item -> item.memory().id() == id);
    }

    @Test
    void failedUploadIsExcludedFromBrowsingUntilRetryWithoutHidingSuccessfulSiblingsOrText()
            throws Exception {
        doThrow(new MediaStorageException("Temporary failure", null))
                .doThrow(new MediaStorageException("Temporary failure", null))
                .doAnswer(
                        invocation -> {
                            invocation
                                    .getArgument(1, InputStream.class)
                                    .transferTo(OutputStream.nullOutputStream());
                            return null;
                        })
                .when(storage)
                .put(any(), any(), eq(3L), eq("image/jpeg"));
        long text = create("Text only");
        JsonNode firstUpload = startUpload();
        JsonNode secondUpload = startUpload();
        long first = firstUpload.required("memoryId").asLong();
        long second = secondUpload.required("memoryId").asLong();
        String failed = firstUpload.required("assetId").asText();
        assertThatThrownBy(() -> put(first, failed)).isInstanceOf(MediaStorageException.class);
        assertThatThrownBy(() -> memories.completeUpload(1L, first, failed, USER))
                .isInstanceOf(MemoryService.InvalidAssetStateException.class);
        long legacy = create("Existing text with pending attachment");
        String attachment = initiate(legacy);
        assertThatThrownBy(() -> put(legacy, attachment)).isInstanceOf(MediaStorageException.class);
        String sibling = secondUpload.required("assetId").asText();
        put(second, sibling);
        initiate(second);
        assertVisible(text, second, legacy);
        assertTextPreview(legacy);

        put(legacy, attachment);
        assertThat(
                        memories.previews(1L, null, MemoryPreviewMediaType.IMAGE, null, 10, USER)
                                .items())
                .extracting(MemoryPreviewItemResponse::assetId)
                .containsExactlyInAnyOrder(attachment, sibling);
        put(first, failed);
        memories.expirePendingUpload(failed, first, Instant.now().plusSeconds(1));
        for (int attempt = 0; attempt < 2; attempt++) {
            assertThat(memories.completeUpload(1L, first, failed, USER).status())
                    .isEqualTo(MemoryAssetStatus.READY);
        }
        assertVisible(text, first, second, legacy);
    }

    @Test
    @Transactional
    void fileModificationSurvivesUploadsWithoutReplacingCaptureOrAdditionTimes() throws Exception {
        doAnswer(
                        invocation -> {
                            invocation
                                    .getArgument(1, InputStream.class)
                                    .transferTo(OutputStream.nullOutputStream());
                            return null;
                        })
                .when(storage)
                .put(any(), any(), eq(3L), eq("image/jpeg"));
        var collection = collections.create("File dates", null, USER).id();
        String path = "/api/collections/" + collection + "/memories";
        String metadata =
                """
                {"title":"Photo","albumId":0,"filename":"photo.jpg","contentType":"image/jpeg",
                 "sizeBytes":3,"fileModifiedAt":"2019-04-08T02:39:18.123Z"}
                """;
        var draft =
                json.readTree(
                        mvc.perform(
                                        post(path + "/uploads")
                                                .contentType(MediaType.APPLICATION_JSON)
                                                .content(metadata))
                                .andExpect(status().isCreated())
                                .andReturn()
                                .getResponse()
                                .getContentAsByteArray());
        long id = draft.required("memoryId").asLong();
        memories.upload(
                collection,
                id,
                draft.required("assetId").asText(),
                3,
                new ByteArrayInputStream(new byte[3]),
                USER);
        mvc.perform(get(path + "/" + id))
                .andExpect(jsonPath("$.fileModifiedAt").value("2019-04-08T02:39:18.123Z"))
                .andExpect(jsonPath("$.assets[0].fileModifiedAt").value("2019-04-08T02:39:18.123Z"))
                .andExpect(jsonPath("$.capturedAt").doesNotExist())
                .andExpect(jsonPath("$.createdAt").isNotEmpty());
        String day = "?zone=America/New_York&from=2019-04-07&to=2019-04-07";
        mvc.perform(get(path + "/date-bounds?zone=America/New_York"))
                .andExpect(jsonPath("$.from").value("2019-04-07"))
                .andExpect(jsonPath("$.to").value("2019-04-07"));
        mvc.perform(get(path + "/previews" + day))
                .andExpect(jsonPath("$.totalItems").value(1))
                .andExpect(
                        jsonPath("$.items[0].memory.fileModifiedAt")
                                .value("2019-04-08T02:39:18.123Z"));
        mvc.perform(get(path + "/latest" + day))
                .andExpect(jsonPath("$[0].fileModifiedAt").value("2019-04-08T02:39:18.123Z"));
        mvc.perform(get(path + "/selection" + day + "&albumId=0"))
                .andExpect(jsonPath("$[0]").value(id));
        mvc.perform(get(path + "/previews?from=2019-04-08&zone=America/New_York"))
                .andExpect(jsonPath("$.totalItems").value(0));
    }

    @Test
    @Transactional
    void laterAttachmentsKeepTheirOwnValidatedModificationTime() throws Exception {
        long id = create("Existing");
        String path = "/api/collections/1/memories/" + id;
        for (String date :
                new String[] {
                    "2019-04-08T03:39:18Z", "1601-01-01T00:00:00Z", "9999-12-31T00:00:00Z"
                }) {
            String request =
                    """
                    {"filename":"attachment.jpg","contentType":"image/jpeg","sizeBytes":3,"fileModifiedAt":"%s"}
                    """
                            .formatted(date);
            mvc.perform(
                            post(path + "/assets")
                                    .contentType(MediaType.APPLICATION_JSON)
                                    .content(request))
                    .andExpect(status().isCreated());
        }
        var memory = memories.get(1L, id, USER);
        assertThat(memory.fileModifiedAt()).isNull();
        assertThat(memory.assets())
                .extracting(MemoryAssetResponse::fileModifiedAt)
                .containsExactlyInAnyOrder(Instant.parse("2019-04-08T03:39:18Z"), null, null);
    }

    @ParameterizedTest
    @CsvSource({"+03:00,2020-07-01T08:22:33Z,false", "'      ',2020-07-01T11:22:33Z,true"})
    void onlyAuthorizedViewersCanReadSavedCaptureDetails(
            String offset, String expected, boolean unzoned) throws Exception {
        long collection = collections.create("Private photos " + unzoned, null, USER).id();
        byte[] data = UploadSampleTest.jpeg("2020:07:01 11:22:33", offset);
        var draft =
                memories.initiateMemoryUpload(
                        collection,
                        new InitialUploadRequest(
                                "Photo",
                                null,
                                0L,
                                "photo.jpg",
                                "image/jpeg",
                                data.length,
                                Instant.parse("2019-04-08T03:39:18Z")),
                        USER);
        doAnswer(
                        invocation -> {
                            InputStream stream = invocation.getArgument(1);
                            assertThat(stream.read()).isEqualTo(255);
                            assertThat(stream.readAllBytes())
                                    .containsExactly(
                                            java.util.Arrays.copyOfRange(data, 1, data.length));
                            return null;
                        })
                .when(storage)
                .put(any(), any(), eq((long) data.length), eq("image/jpeg"));
        memories.upload(
                collection,
                draft.memoryId(),
                draft.assetId(),
                data.length,
                new ByteArrayInputStream(data),
                USER);
        String path = "/api/collections/{id}/memories/{memory}";
        var latest = memories.latest(collection, USER).getFirst();
        var preview =
                memories.previews(collection, null, null, null, 1, USER)
                        .items()
                        .getFirst()
                        .memory();
        assertThat(latest.capturedAt()).isEqualTo(Instant.parse(expected));
        assertThat(latest.captureTimeUnzoned()).isEqualTo(unzoned);
        assertThat(preview.capturedAt()).isEqualTo(Instant.parse(expected));
        assertThat(preview.captureTimeUnzoned()).isEqualTo(unzoned);
        mvc.perform(get(path, collection, draft.memoryId()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.fileModifiedAt").value("2019-04-08T03:39:18Z"))
                .andExpect(jsonPath("$.capturedAt").value(expected))
                .andExpect(jsonPath("$.createdAt").isNotEmpty())
                .andExpect(jsonPath("$.assets[0].capturedAt").value(expected))
                .andExpect(jsonPath("$.captureTimeUnzoned").value(unzoned))
                .andExpect(jsonPath("$.assets[0].captureTimeUnzoned").value(unzoned))
                .andExpect(jsonPath("$.assets[0].cameraMake").value("ABC"))
                .andExpect(jsonPath("$.assets[0].cameraModel").value("123"))
                .andExpect(jsonPath("$.assets[0].width").value(800))
                .andExpect(jsonPath("$.assets[0].height").value(600));
        mvc.perform(
                        get(path, collection, draft.memoryId())
                                .with(
                                        org.springframework.security.test.web.servlet.request
                                                .SecurityMockMvcRequestPostProcessors.user(
                                                        "outsider@example.test")
                                                .roles("MEMBER")))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.fileModifiedAt").doesNotExist())
                .andExpect(jsonPath("$.capturedAt").doesNotExist())
                .andExpect(jsonPath("$.assets").doesNotExist());
    }

    private long create(String title) {
        return memories.create(1L, 0L, title, null, USER).id();
    }

    private String initiate(long memory) {
        return memories.initiateUpload(
                        1L, memory, new UploadRequest("photo.jpg", "image/jpeg", 3L, null), USER)
                .assetId();
    }

    private void put(long memory, String asset) throws IOException {
        memories.upload(1L, memory, asset, 3, new ByteArrayInputStream(new byte[3]), USER);
    }

    private void assertVisible(Long... ids) {
        assertThat(repository.findActiveByCollectionOrderByMemoryDate(1L))
                .extracting(Memory::getId)
                .containsExactlyInAnyOrder(ids);
        assertThat(memories.previews(1L, null, null, null, 10, USER).totalItems())
                .isEqualTo(ids.length);
        assertThat(memories.previews(1L, null, null, null, 10, USER).items())
                .extracting(item -> item.memory().id())
                .containsExactlyInAnyOrder(ids);
        assertThat(memories.latest(1L, USER))
                .extracting(MemoryResponse::id)
                .containsExactlyInAnyOrder(ids);
        assertThat(memories.selectionIds(1L, null, USER)).containsExactlyInAnyOrder(ids);
        assertThat(memories.selectionIds(1L, 0L, USER)).containsExactlyInAnyOrder(ids);
        assertThat(albums.listSummaries(1L, 0, 4, USER).items().getFirst().activeMemoryCount())
                .isEqualTo(ids.length);
    }
}
