package com.gugum.familyservice;

import static org.hamcrest.Matchers.is;
import static org.hamcrest.Matchers.nullValue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;

import com.gugum.familyservice.memory.MemoryAsset;
import com.gugum.familyservice.memory.MemoryAssetRepository;
import jakarta.persistence.EntityManagerFactory;
import org.junit.jupiter.api.Test;
import org.hibernate.SessionFactory;
import org.hibernate.stat.Statistics;
import org.assertj.core.api.Assertions;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.security.test.context.support.WithMockUser;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.annotation.DirtiesContext;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.jdbc.core.JdbcTemplate;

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
    @Autowired
    private EntityManagerFactory entityManagerFactory;
    @Autowired
    private JdbcTemplate jdbcTemplate;

    @Test
    void onlyAnInvalidBearerTokenMarksTheBrowserSessionAsInvalid() throws Exception {
        mockMvc.perform(get("/api/collections/1/memories"))
                .andExpect(status().isUnauthorized())
                .andExpect(header().doesNotExist("X-Gugum-Session-Invalid"));

        mockMvc.perform(get("/api/collections/1/memories")
                        .header("Authorization", "Bearer malformed-token"))
                .andExpect(status().isUnauthorized())
                .andExpect(header().string("X-Gugum-Session-Invalid", "true"));
    }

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

        mockMvc.perform(get("/api/collections/{collectionId}/memories/latest?albumId={albumId}", collectionId, images))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(2));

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
    void albumSelectionReturnsOnlyActiveMemoryIdsForTheRequestedAlbum() throws Exception {
        long collectionId = 1L;
        long selectedAlbum = createAlbum(collectionId, "Selected");
        long otherAlbum = createAlbum(collectionId, "Other");
        long selectedMemory = createMemory(collectionId, "In selected", selectedAlbum);
        createMemory(collectionId, "In other", otherAlbum);
        long deletedMemory = createMemory(collectionId, "Deleted", selectedAlbum);
        mockMvc.perform(delete("/api/collections/{collectionId}/memories/{memoryId}", collectionId, deletedMemory))
                .andExpect(status().isNoContent());

        mockMvc.perform(get("/api/collections/{collectionId}/memories/selection?albumId={albumId}", collectionId, selectedAlbum))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(1))
                .andExpect(jsonPath("$[0]").value(selectedMemory));
    }

    @Test
    @WithMockUser(username = "owner@gugum.local", roles = "OWNER")
    void collectionSelectionReturnsAllActiveMemoryIdsWhenNoAlbumIsRequested() throws Exception {
        String collectionResponse = mockMvc.perform(post("/api/collections")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"Collection selection fixture\"}"))
                .andExpect(status().isCreated())
                .andReturn().getResponse().getContentAsString();
        long collectionId = objectMapper.readTree(collectionResponse).get("id").asLong();
        long firstAlbum = createAlbum(collectionId, "First");
        long secondAlbum = createAlbum(collectionId, "Second");
        long firstMemory = createMemory(collectionId, "First memory", firstAlbum);
        long secondMemory = createMemory(collectionId, "Second memory", secondAlbum);
        long deletedMemory = createMemory(collectionId, "Deleted", firstAlbum);
        mockMvc.perform(delete("/api/collections/{collectionId}/memories/{memoryId}", collectionId, deletedMemory))
                .andExpect(status().isNoContent());

        mockMvc.perform(get("/api/collections/{collectionId}/memories/selection", collectionId))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(2))
                .andExpect(jsonPath("$[0]").value(secondMemory))
                .andExpect(jsonPath("$[1]").value(firstMemory));
    }

    @Test
    @WithMockUser(username = "owner@gugum.local", roles = "OWNER")
    void chunkEndpointsUseAFixedNumberOfSqlStatements() throws Exception {
        String collectionResponse = mockMvc.perform(post("/api/collections")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"Bounded query fixture\"}"))
                .andExpect(status().isCreated())
                .andReturn().getResponse().getContentAsString();
        long collectionId = objectMapper.readTree(collectionResponse).get("id").asLong();
        long albumId = createAlbum(collectionId, "Chunked");
        for (int index = 0; index < 65; index++) {
            long memoryId = createMemory(collectionId, "Memory " + index, albumId);
            assets.save(readyAsset(memoryId, "photo-" + index + ".jpg", "image/jpeg"));
        }
        for (int index = 0; index < 5; index++) {
            createAlbum(collectionId, "Additional " + index);
        }

        Statistics statistics = entityManagerFactory.unwrap(SessionFactory.class).getStatistics();
        statistics.setStatisticsEnabled(true);

        statistics.clear();
        mockMvc.perform(get("/api/collections/{collectionId}/memories/previews?size=1", collectionId))
                .andExpect(status().isOk());
        long onePreviewStatementCount = statistics.getPrepareStatementCount();

        statistics.clear();
        mockMvc.perform(get("/api/collections/{collectionId}/memories/previews?size=60", collectionId))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items.length()").value(60));
        long maximumPreviewStatementCount = statistics.getPrepareStatementCount();

        statistics.clear();
        mockMvc.perform(get("/api/collections/{collectionId}/albums/summaries?page=0&size=1", collectionId))
                .andExpect(status().isOk());
        long oneAlbumStatementCount = statistics.getPrepareStatementCount();

        statistics.clear();
        mockMvc.perform(get("/api/collections/{collectionId}/albums/summaries?page=0&size=4", collectionId))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items.length()").value(4));
        long maximumAlbumStatementCount = statistics.getPrepareStatementCount();

        Assertions.assertThat(maximumPreviewStatementCount).isLessThanOrEqualTo(5L)
                .isLessThanOrEqualTo(onePreviewStatementCount + 1);
        Assertions.assertThat(maximumAlbumStatementCount).isLessThanOrEqualTo(4L)
                .isLessThanOrEqualTo(oneAlbumStatementCount + 1);
    }

    @Test
    void chunkIndexesAreSelectedForRepresentativeQueries() {
        // This assertion checks H2 plans; PostgreSQL plans depend on table statistics and data volume.
        org.junit.jupiter.api.Assumptions.assumeTrue(Boolean.TRUE.equals(jdbcTemplate.execute(
                (org.springframework.jdbc.core.ConnectionCallback<Boolean>) connection ->
                        connection.getMetaData().getDatabaseProductName().equals("H2"))));
        assertUsesIndex("EXPLAIN SELECT id FROM memories WHERE collection_id = 1 AND deleted_at IS NULL "
                + "ORDER BY created_at DESC, id DESC LIMIT 36", "IDX_MEMORIES_ACTIVE_FEED");
        assertUsesIndex("EXPLAIN SELECT id FROM memories WHERE collection_id = 1 AND deleted_at IS NOT NULL "
                + "ORDER BY deleted_at DESC, id DESC LIMIT 36", "IDX_MEMORIES_DELETED_FEED");
        assertUsesIndex("EXPLAIN SELECT memory_id FROM memory_albums WHERE album_id = 1", "IDX_MEMORY_ALBUMS_ALBUM_MEMORY");
        assertUsesIndex("EXPLAIN SELECT id FROM memory_assets WHERE memory_id = 1 AND status = 'READY' "
                + "ORDER BY created_at, id", "IDX_MEMORY_ASSETS_MEMORY_READY_CREATED");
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

    private void assertUsesIndex(String sql, String indexName) {
        String plan = jdbcTemplate.queryForObject(sql, String.class);
        Assertions.assertThat(plan.toUpperCase()).contains(indexName);
    }
}
