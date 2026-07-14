package com.gugum.familyservice.memory;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import com.gugum.familyservice.media.MediaStorage;
import com.gugum.familyservice.collection.CollectionAccessService;
import com.gugum.familyservice.collection.RequestActor;
import com.gugum.familyservice.album.AlbumService;
import com.gugum.familyservice.security.UserRole;
import java.util.Optional;
import org.junit.jupiter.api.Test;

class MemoryServiceTest {

    @Test
    void createsPendingAssetAndReturnsSignedUploadUrl() {
        MemoryRepository memories = mock(MemoryRepository.class);
        MemoryAssetRepository assets = mock(MemoryAssetRepository.class);
        MediaStorage storage = mock(MediaStorage.class);
        CollectionAccessService collectionAccess = mock(CollectionAccessService.class);
        AlbumService albums = mock(AlbumService.class);
        Memory memory = mock(Memory.class);
        when(memory.getId()).thenReturn(42L);
        when(memory.getCollectionId()).thenReturn(1L);
        when(memories.findById(42L)).thenReturn(Optional.of(memory));
        when(assets.save(any(MemoryAsset.class))).thenAnswer(invocation -> invocation.getArgument(0));
        when(storage.createUploadUrl(any(String.class))).thenReturn("https://media.example/upload");

        MemoryService service = new MemoryService(memories, assets, storage, collectionAccess, albums, 1_000_000L);
        UploadUrlResponse response = service.initiateUpload(1L, 42L, "holiday.jpg", "image/jpeg", 500L,
                new RequestActor("owner@gugum.local", UserRole.OWNER));

        assertThat(response.assetId()).isNotBlank();
        assertThat(response.uploadUrl()).isEqualTo("https://media.example/upload");
        assertThat(response.method()).isEqualTo("PUT");
    }
}
