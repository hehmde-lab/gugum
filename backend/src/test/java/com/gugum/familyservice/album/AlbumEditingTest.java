package com.gugum.familyservice.album;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.gugum.familyservice.collection.CollectionAccessGrant;
import com.gugum.familyservice.collection.CollectionAccessGrantRepository;
import com.gugum.familyservice.collection.CollectionPermission;
import com.gugum.familyservice.collection.MemoryCollection;
import com.gugum.familyservice.collection.MemoryCollectionRepository;
import com.gugum.familyservice.memory.Memory;
import com.gugum.familyservice.memory.MemoryAsset;
import com.gugum.familyservice.memory.MemoryAssetRepository;
import com.gugum.familyservice.memory.MemoryRepository;
import java.util.List;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.security.test.context.support.WithMockUser;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;

@SpringBootTest(
        properties =
                "spring.datasource.url=jdbc:h2:mem:album_editing;DB_CLOSE_DELAY=-1;MODE=PostgreSQL")
@AutoConfigureMockMvc
@ActiveProfiles("test")
@WithMockUser(username = "editor@example.test", roles = "MEMBER")
class AlbumEditingTest {
    private static final String OWNER = "owner@example.test";
    private static final String PATH = "/api/collections/{collectionId}/albums/{albumId}";
    @Autowired private MockMvc mvc;
    @Autowired private MemoryCollectionRepository collections;
    @Autowired private CollectionAccessGrantRepository grants;
    @Autowired private AlbumRepository albums;
    @Autowired private MemoryRepository memories;
    @Autowired private MemoryAssetRepository assets;
    private long collection;
    private long unsorted;
    private long album;

    @BeforeEach
    void setUp() {
        collection = collections.save(new MemoryCollection("Archive", null, OWNER)).getId();
        grants.save(
                new CollectionAccessGrant(
                        collection, "editor@example.test", null, CollectionPermission.CONTRIBUTE));
        grants.save(
                new CollectionAccessGrant(
                        collection, "viewer@example.test", null, CollectionPermission.VIEW));
        unsorted =
                albums.save(new Album(collection, AlbumService.NO_ALBUM_NAME, null, OWNER, true))
                        .getId();
        album = albums.save(new Album(collection, "Summer", "By the lake", OWNER)).getId();
    }

    @Test
    void selectedVideoWinsOverNewerPhotosUntilTrashedAndCanBePurged() throws Exception {
        long first = memory(album);
        String video = ready(first, "video/mp4");
        for (int i = 0; i < 6; i++) ready(memory(album), "image/jpeg");
        choose(video).andExpect(status().isNoContent());
        edit(album, "{\"name\":\"  Holiday  \"}").andExpect(status().isNoContent());
        mvc.perform(get("/api/collections/{id}/albums/summaries", collection))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items[0].name").value("Holiday"))
                .andExpect(jsonPath("$.items[0].description").value("By the lake"))
                .andExpect(jsonPath("$.items[0].previews[0].assetId").value(video))
                .andExpect(jsonPath("$.items[0].previews.length()").value(5));
        trash(first);
        choose(video).andExpect(status().isBadRequest());
        mvc.perform(get("/api/collections/{id}/albums/summaries", collection))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items[0].previews[0].contentType").value("image/jpeg"));
        assets.deleteById(video);
        assertThat(albums.existsById(album)).isTrue();
    }

    @Test
    void rejectsInvalidEditsAndNonMemberOrPendingCovers() throws Exception {
        for (String body :
                List.of("{}", "{\"name\":\" \"}", "{\"name\":\"A\",\"coverAssetId\":\"x\"}")) {
            edit(album, body).andExpect(status().isBadRequest());
        }
        String pending =
                assets.save(new MemoryAsset(memory(album), "img.jpg", "image/jpeg", 1)).getId();
        choose(pending).andExpect(status().isBadRequest());
        choose(ready(memory(unsorted), "image/jpeg")).andExpect(status().isBadRequest());
        long foreign = albums.save(new Album(1L, "Elsewhere", null, OWNER)).getId();
        long otherMemory =
                memories.save(new Memory(1L, foreign, "Private", null, OWNER, "MEMBER")).getId();
        choose(ready(otherMemory, "image/jpeg")).andExpect(status().isBadRequest());
        assertThat(albums.findById(album).orElseThrow().getName()).isEqualTo("Summer");
    }

    @Test
    void systemAndForeignAlbumsCannotBeEditedOrDeleted() throws Exception {
        long foreign = albums.save(new Album(1L, "Elsewhere", null, OWNER)).getId();
        for (long id : List.of(0L, unsorted, foreign)) {
            edit(id, "{\"name\":\"New\"}").andExpect(status().isNotFound());
            mvc.perform(delete(PATH, collection, id)).andExpect(status().isNotFound());
        }
        assertThat(albums.findById(unsorted).orElseThrow().getName())
                .isEqualTo(AlbumService.NO_ALBUM_NAME);
        assertThat(albums.findById(foreign).orElseThrow().getName()).isEqualTo("Elsewhere");
    }

    @Test
    @WithMockUser(username = "viewer@example.test", roles = "MEMBER")
    void viewerCannotMakeChanges() throws Exception {
        String photo = ready(memory(album), "image/jpeg");
        edit(album, "{\"name\":\"New\"}").andExpect(status().isForbidden());
        choose(photo).andExpect(status().isForbidden());
        mvc.perform(delete(PATH, collection, album)).andExpect(status().isForbidden());
        assertThat(albums.findById(album).orElseThrow().getName()).isEqualTo("Summer");
    }

    @Test
    void deletingAnAlbumPreservesOtherMembershipsAssetsAndTrash() throws Exception {
        long other = albums.save(new Album(collection, "Also here", null, OWNER)).getId();
        long shared = memory(album, other);
        long single = memory(album);
        long deleted = memory(album);
        String photo = ready(shared, "image/jpeg");
        choose(photo).andExpect(status().isNoContent());
        trash(deleted);
        mvc.perform(delete(PATH, collection, album)).andExpect(status().isNoContent());
        assertThat(albums.existsById(album)).isFalse();
        assertThat(assets.existsById(photo)).isTrue();
        assertThat(memories.findById(deleted).orElseThrow().isDeleted()).isTrue();
        assertThat(memories.findById(single).orElseThrow().isDeleted()).isFalse();
        assertThat(memories.findById(shared).orElseThrow().isDeleted()).isFalse();
        assertMembership(shared, other);
        assertMembership(single, unsorted);
        assertMembership(deleted, unsorted);
    }

    private void assertMembership(long memoryId, long expectedAlbum) {
        assertThat(memories.findAlbumMembershipsByMemoryIds(List.of(memoryId)))
                .extracting(MemoryRepository.MemoryAlbumMembershipProjection::getAlbumId)
                .containsExactly(expectedAlbum);
    }

    private void trash(long id) throws Exception {
        mvc.perform(delete("/api/collections/{id}/memories/{memory}", collection, id))
                .andExpect(status().isNoContent());
    }

    private ResultActions edit(long id, String body) throws Exception {
        return mvc.perform(
                patch(PATH, collection, id).contentType(MediaType.APPLICATION_JSON).content(body));
    }

    private ResultActions choose(String asset) throws Exception {
        return edit(album, "{\"coverAssetId\":\"" + asset + "\"}");
    }

    private long memory(long albumId, Long... others) {
        Memory memory = new Memory(collection, albumId, "Sunset", null, OWNER, "MEMBER");
        memory.getAlbumIds().addAll(List.of(others));
        return memories.save(memory).getId();
    }

    private String ready(long memoryId, String type) {
        MemoryAsset asset = new MemoryAsset(memoryId, "sunset", type, 1);
        asset.markReady(1, type);
        return assets.save(asset).getId();
    }
}
