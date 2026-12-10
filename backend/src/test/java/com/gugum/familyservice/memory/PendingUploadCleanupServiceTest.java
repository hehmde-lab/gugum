package com.gugum.familyservice.memory;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.gugum.familyservice.album.AlbumService;
import com.gugum.familyservice.collection.CollectionAccessService;
import com.gugum.familyservice.media.MediaStorage;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import org.junit.jupiter.api.Test;
import org.springframework.data.domain.Pageable;

class PendingUploadCleanupServiceTest {
    @Test
    void schedulerUsesBoundedManagedBatchAndDelegatesToLockedRecheck() {
        var assets = mock(MemoryAssetRepository.class);
        var memories = mock(MemoryService.class);
        var asset = new MemoryAsset(42L, "photo.jpg", "image/jpeg", 3);
        when(assets.findByStatusAndObjectKeyEndingWithAndCreatedAtBeforeOrderByCreatedAtAsc(
                eq(MemoryAssetStatus.PENDING_UPLOAD), eq(MemoryAsset.MANAGED_PENDING_SUFFIX), any(), any()))
                .thenReturn(List.of(asset));
        new PendingUploadCleanupService(assets, memories).cleanup();
        var cutoff = org.mockito.ArgumentCaptor.forClass(Instant.class);
        var page = org.mockito.ArgumentCaptor.forClass(Pageable.class);
        verify(assets).findByStatusAndObjectKeyEndingWithAndCreatedAtBeforeOrderByCreatedAtAsc(
                eq(MemoryAssetStatus.PENDING_UPLOAD), eq(MemoryAsset.MANAGED_PENDING_SUFFIX), cutoff.capture(), page.capture());
        assertThat(page.getValue().getPageSize()).isEqualTo(100);
        assertThat(cutoff.getValue()).isBetween(Instant.now().minusSeconds(86410), Instant.now().minusSeconds(86390));
        verify(memories).expirePendingUpload(asset.getId(), 42L, cutoff.getValue());
    }

    @Test
    void recheckDeletesOnlyStaleManagedPendingMetadata() {
        var assets = mock(MemoryAssetRepository.class);
        var storage = mock(MediaStorage.class);
        var service = new MemoryService(mock(MemoryRepository.class), assets, storage,
                mock(CollectionAccessService.class), mock(AlbumService.class), 100);
        Instant cutoff = Instant.now();
        var stale = mock(MemoryAsset.class);
        when(stale.getStatus()).thenReturn(MemoryAssetStatus.PENDING_UPLOAD);
        when(stale.getObjectKey()).thenReturn("x" + MemoryAsset.MANAGED_PENDING_SUFFIX);
        when(stale.getCreatedAt()).thenReturn(cutoff.minusSeconds(1));
        when(assets.lockByIdAndMemoryId("stale", 42L)).thenReturn(Optional.of(stale));
        service.expirePendingUpload("stale", 42L, cutoff);
        verify(assets).delete(stale);

        var legacy = mock(MemoryAsset.class);
        when(legacy.getStatus()).thenReturn(MemoryAssetStatus.PENDING_UPLOAD);
        when(legacy.getObjectKey()).thenReturn("families/single/memories/42/legacy");
        when(assets.lockByIdAndMemoryId("legacy", 42L)).thenReturn(Optional.of(legacy));
        var ready = mock(MemoryAsset.class);
        when(ready.getStatus()).thenReturn(MemoryAssetStatus.READY);
        when(assets.lockByIdAndMemoryId("ready", 42L)).thenReturn(Optional.of(ready));
        var fresh = mock(MemoryAsset.class);
        when(fresh.getStatus()).thenReturn(MemoryAssetStatus.PENDING_UPLOAD);
        when(fresh.getObjectKey()).thenReturn("x" + MemoryAsset.MANAGED_PENDING_SUFFIX);
        when(fresh.getCreatedAt()).thenReturn(cutoff);
        when(assets.lockByIdAndMemoryId("fresh", 42L)).thenReturn(Optional.of(fresh));
        for (String id : List.of("legacy", "ready", "fresh", "missing")) service.expirePendingUpload(id, 42L, cutoff);
        verify(assets, never()).delete(legacy);
        verify(assets, never()).delete(ready);
        verify(assets, never()).delete(fresh);
        verifyNoInteractions(storage);
    }
}
