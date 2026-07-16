package com.gugum.familyservice;

import static org.hamcrest.Matchers.is;
import static org.hamcrest.Matchers.nullValue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.gugum.familyservice.memory.MemoryAsset;
import com.gugum.familyservice.memory.MemoryAssetRepository;
import org.junit.jupiter.api.Test;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.security.test.context.support.WithMockUser;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.annotation.DirtiesContext;
import org.springframework.test.web.servlet.MockMvc;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
@DirtiesContext(classMode = DirtiesContext.ClassMode.AFTER_EACH_TEST_METHOD)
class MemoryControllerTest {

    @Autowired
    private MockMvc mockMvc;
    @Autowired
    private ObjectMapper objectMapper;
    @Autowired
    private MemoryAssetRepository assets;

    @Test
    @WithMockUser(username = "owner@gugum.local", roles = "OWNER")
    void ownerCanCreateListAndDeleteMemories() throws Exception {
        String albumResponse = mockMvc.perform(post("/api/collections/1/albums")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"Summer 2026\"}"))
                .andExpect(status().isCreated())
                .andReturn().getResponse().getContentAsString();
        long albumId = objectMapper.readTree(albumResponse).get("id").asLong();

        String response = mockMvc.perform(post("/api/collections/1/memories")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"title\":\"Summer trip\",\"description\":\"Great memories from the lake.\",\"albumId\":" + albumId + "}"))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.title").value("Summer trip"))
                .andExpect(jsonPath("$.albumIds[0]").value(albumId))
                .andReturn().getResponse().getContentAsString();
        long memoryId = objectMapper.readTree(response).get("id").asLong();

        mockMvc.perform(patch("/api/collections/1/memories/{memoryId}", memoryId)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"title\":\"Updated trip\",\"description\":\"Updated details.\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.title").value("Updated trip"))
                .andExpect(jsonPath("$.description").value("Updated details."));

        mockMvc.perform(get("/api/collections/1/memories"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].title", is("Updated trip")));

        mockMvc.perform(delete("/api/collections/1/memories/{memoryId}", memoryId))
                .andExpect(status().isNoContent());

        mockMvc.perform(get("/api/collections/1/memories"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[?(@.id == " + memoryId + ")]").isEmpty());

        mockMvc.perform(get("/api/collections/1/memories/deleted"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].id").value(memoryId))
                .andExpect(jsonPath("$[0].deletedByEmail").value("owner@gugum.local"))
                .andExpect(jsonPath("$[0].deletedAt").isNotEmpty())
                .andExpect(jsonPath("$[0].purgeAt").isNotEmpty());

        mockMvc.perform(post("/api/collections/1/memories/deleted/{memoryId}/restore", memoryId))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.id").value(memoryId))
                .andExpect(jsonPath("$.albumIds[0]").value(albumId));

        mockMvc.perform(get("/api/collections/1/memories"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[?(@.id == " + memoryId + ")]").isNotEmpty());

        mockMvc.perform(delete("/api/collections/1/memories/{memoryId}", memoryId))
                .andExpect(status().isNoContent());

        mockMvc.perform(delete("/api/collections/1/memories/deleted/{memoryId}", memoryId))
                .andExpect(status().isNoContent());

        mockMvc.perform(get("/api/collections/1/memories/deleted"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[?(@.id == " + memoryId + ")]").isEmpty());

        mockMvc.perform(post("/api/collections/1/memories")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"title\":\"No album\",\"description\":\"This must fail.\"}"))
                .andExpect(status().isBadRequest());

        mockMvc.perform(post("/api/collections/1/memories")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"title\":\"No description\",\"albumId\":" + albumId + "}"))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.description", nullValue()));
    }

    @Test
    @WithMockUser(username = "owner@gugum.local", roles = "OWNER")
    void everyNewCollectionHasTheSystemNoAlbumAndAcceptsItsSpecialId() throws Exception {
        String collectionResponse = mockMvc.perform(post("/api/collections")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"Unsorted memories\"}"))
                .andExpect(status().isCreated())
                .andReturn().getResponse().getContentAsString();
        long collectionId = objectMapper.readTree(collectionResponse).get("id").asLong();

        mockMvc.perform(get("/api/collections/{collectionId}/albums", collectionId))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].id").value(0))
                .andExpect(jsonPath("$[0].name").value("Спогади без альбому"))
                .andExpect(jsonPath("$[0].noAlbum").value(true));

        mockMvc.perform(post("/api/collections/{collectionId}/memories", collectionId)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"title\":\"Unsorted memory\",\"albumId\":0}"))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.albumIds[0]").value(0));
    }

    @Test
    @WithMockUser(username = "owner@gugum.local", roles = "OWNER")
    void albumSummariesArePagedAndCountOnlyActiveUniqueMemories() throws Exception {
        String collectionResponse = mockMvc.perform(post("/api/collections")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"Album summary fixture\"}"))
                .andExpect(status().isCreated())
                .andReturn().getResponse().getContentAsString();
        long collectionId = objectMapper.readTree(collectionResponse).get("id").asLong();
        long alphaId = createAlbum(collectionId, "Alpha");
        long betaId = createAlbum(collectionId, "Beta");
        String firstMemory = mockMvc.perform(post("/api/collections/{collectionId}/memories", collectionId)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"title\":\"Shared\",\"albumId\":" + alphaId + "}"))
                .andExpect(status().isCreated())
                .andReturn().getResponse().getContentAsString();
        long sharedMemoryId = objectMapper.readTree(firstMemory).get("id").asLong();
        for (int index = 0; index < 6; index++) {
            MemoryAsset asset = new MemoryAsset(sharedMemoryId, "photo-" + index + ".jpg", "image/jpeg", 100L);
            asset.markReady(100L, "image/jpeg");
            assets.save(asset);
        }

        mockMvc.perform(post("/api/collections/{collectionId}/memories/{memoryId}/album-memberships", collectionId, sharedMemoryId)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"targetAlbumId\":" + betaId + ",\"operation\":\"ADD\"}"))
                .andExpect(status().isOk());

        String deletedMemory = mockMvc.perform(post("/api/collections/{collectionId}/memories", collectionId)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"title\":\"Deleted\",\"albumId\":" + alphaId + "}"))
                .andExpect(status().isCreated())
                .andReturn().getResponse().getContentAsString();
        long deletedMemoryId = objectMapper.readTree(deletedMemory).get("id").asLong();
        mockMvc.perform(delete("/api/collections/{collectionId}/memories/{memoryId}", collectionId, deletedMemoryId))
                .andExpect(status().isNoContent());

        mockMvc.perform(get("/api/collections/{collectionId}/albums/summaries?page=0&size=4", collectionId))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items.length()").value(3))
                .andExpect(jsonPath("$.totalItems").value(3))
                .andExpect(jsonPath("$.hasMore").value(false))
                .andExpect(jsonPath("$.items[0].name").value("Alpha"))
                .andExpect(jsonPath("$.items[0].activeMemoryCount").value(1))
                .andExpect(jsonPath("$.items[1].name").value("Beta"))
                .andExpect(jsonPath("$.items[1].activeMemoryCount").value(1))
                .andExpect(jsonPath("$.items[0].previews.length()").value(5))
                .andExpect(jsonPath("$.items[1].previews.length()").value(5))
                .andExpect(jsonPath("$.items[2].id").value(0))
                .andExpect(jsonPath("$.items[2].previews.length()").value(0));
    }

    @Test
    @WithMockUser(username = "owner@gugum.local", roles = "OWNER")
    void latestAndPreviewFeedsAreBoundedFilteredAndCursorBased() throws Exception {
        String collectionResponse = mockMvc.perform(post("/api/collections")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"Preview feed fixture\"}"))
                .andExpect(status().isCreated())
                .andReturn().getResponse().getContentAsString();
        long collectionId = objectMapper.readTree(collectionResponse).get("id").asLong();
        long images = createAlbum(collectionId, "Images");
        long videos = createAlbum(collectionId, "Videos");
        long firstMemory = createMemory(collectionId, "First", images);
        long secondMemory = createMemory(collectionId, "Second", videos);
        long textOnlyMemory = createMemory(collectionId, "Text only", images);
        assets.save(readyAsset(firstMemory, "one.jpg", "image/jpeg"));
        assets.save(readyAsset(firstMemory, "two.jpg", "image/jpeg"));
        assets.save(readyAsset(secondMemory, "clip.mp4", "video/mp4"));

        mockMvc.perform(get("/api/collections/{collectionId}/memories/latest", collectionId))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(3))
                .andExpect(jsonPath("$[0].assets.length()").value(0));

        String firstChunk = mockMvc.perform(get("/api/collections/{collectionId}/memories/previews?size=2", collectionId))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items.length()").value(2))
                .andExpect(jsonPath("$.totalItems").value(4))
                .andExpect(jsonPath("$.hasMore").value(true))
                .andReturn().getResponse().getContentAsString();
        String cursor = objectMapper.readTree(firstChunk).get("nextCursor").asText();

        mockMvc.perform(get("/api/collections/{collectionId}/memories/previews?size=2&cursor=" + cursor, collectionId))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items.length()").value(2))
                .andExpect(jsonPath("$.hasMore").value(false));

        mockMvc.perform(get("/api/collections/{collectionId}/memories/previews?albumId=" + images + "&mediaType=IMAGE", collectionId))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.totalItems").value(2))
                .andExpect(jsonPath("$.items.length()").value(2))
                .andExpect(jsonPath("$.items[0].memory.assets[0].downloadUrl").value(nullValue()));
    }

    @Test
    @WithMockUser(username = "owner@gugum.local", roles = "OWNER")
    void contributorCanAddMoveAndRemoveAlbumMembershipsWithoutDuplicatingTheMemory() throws Exception {
        long firstAlbumId = createAlbum("First album");
        long secondAlbumId = createAlbum("Second album");
        String memoryResponse = mockMvc.perform(post("/api/collections/1/memories")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"title\":\"Shared moment\",\"albumId\":" + firstAlbumId + "}"))
                .andExpect(status().isCreated())
                .andReturn().getResponse().getContentAsString();
        long memoryId = objectMapper.readTree(memoryResponse).get("id").asLong();

        mockMvc.perform(post("/api/collections/1/memories/{memoryId}/album-memberships", memoryId)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"targetAlbumId\":" + secondAlbumId + ",\"operation\":\"ADD\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.id").value(memoryId))
                .andExpect(jsonPath("$.albumIds.length()").value(2));

        mockMvc.perform(post("/api/collections/1/memories/{memoryId}/album-memberships", memoryId)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"targetAlbumId\":" + firstAlbumId + ",\"operation\":\"REMOVE_FROM_ALBUM\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.albumIds.length()").value(1))
                .andExpect(jsonPath("$.albumIds[0]").value(secondAlbumId));

        mockMvc.perform(get("/api/collections/1/memories"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(1));
    }

    private long createAlbum(String name) throws Exception {
        return createAlbum(1L, name);
    }

    private long createAlbum(long collectionId, String name) throws Exception {
        String response = mockMvc.perform(post("/api/collections/{collectionId}/albums", collectionId)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"" + name + "\"}"))
                .andExpect(status().isCreated())
                .andReturn().getResponse().getContentAsString();
        return objectMapper.readTree(response).get("id").asLong();
    }

    private long createMemory(long collectionId, String title, long albumId) throws Exception {
        String response = mockMvc.perform(post("/api/collections/{collectionId}/memories", collectionId)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"title\":\"" + title + "\",\"albumId\":" + albumId + "}"))
                .andExpect(status().isCreated())
                .andReturn().getResponse().getContentAsString();
        return objectMapper.readTree(response).get("id").asLong();
    }

    private MemoryAsset readyAsset(long memoryId, String filename, String contentType) {
        MemoryAsset asset = new MemoryAsset(memoryId, filename, contentType, 100L);
        asset.markReady(100L, contentType);
        return asset;
    }
}
