package com.gugum.familyservice.memory;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.gugum.familyservice.media.MediaStorage;
import com.gugum.familyservice.collection.CollectionAccessService;
import com.gugum.familyservice.collection.RequestActor;
import com.gugum.familyservice.album.AlbumService;
import com.gugum.familyservice.security.UserRole;
import java.util.Optional;
import java.util.List;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.util.zip.ZipInputStream;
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

    @Test
    void streamsSelectedReadyAssetsAsOneArchive() throws Exception {
        MemoryRepository memories = mock(MemoryRepository.class);
        MemoryAssetRepository assets = mock(MemoryAssetRepository.class);
        MediaStorage storage = mock(MediaStorage.class);
        CollectionAccessService collectionAccess = mock(CollectionAccessService.class);
        AlbumService albums = mock(AlbumService.class);
        Memory memory = mock(Memory.class);
        MemoryAsset asset = mock(MemoryAsset.class);
        RequestActor actor = new RequestActor("viewer@gugum.local", UserRole.MEMBER);
        when(memory.getId()).thenReturn(42L);
        when(memory.getCollectionId()).thenReturn(1L);
        when(memories.findById(42L)).thenReturn(Optional.of(memory));
        when(asset.getStatus()).thenReturn(MemoryAssetStatus.READY);
        when(asset.getObjectKey()).thenReturn("families/single/memories/42/asset");
        when(asset.getOriginalFilename()).thenReturn("family photo.jpg");
        when(assets.findAllByMemoryIdOrderByCreatedAtAsc(42L)).thenReturn(List.of(asset));
        when(storage.open("families/single/memories/42/asset")).thenReturn(new ByteArrayInputStream("photo-bytes".getBytes()));

        MemoryService service = new MemoryService(memories, assets, storage, collectionAccess, albums, 1_000_000L);
        List<MemoryService.ArchiveAsset> archiveAssets = service.archiveAssets(1L, List.of(42L), actor);
        ByteArrayOutputStream output = new ByteArrayOutputStream();
        service.writeArchive(archiveAssets, output);

        try (ZipInputStream archive = new ZipInputStream(new ByteArrayInputStream(output.toByteArray()))) {
            assertThat(archive.getNextEntry().getName()).isEqualTo("001-family photo.jpg");
            assertThat(new String(archive.readAllBytes())).isEqualTo("photo-bytes");
        }
        verify(collectionAccess).requireView(1L, actor);
    }
}
