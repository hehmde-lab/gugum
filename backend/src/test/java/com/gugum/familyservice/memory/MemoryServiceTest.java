package com.gugum.familyservice.memory;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

import com.gugum.familyservice.album.AlbumService;
import com.gugum.familyservice.collection.CollectionAccessService;
import com.gugum.familyservice.collection.RequestActor;
import com.gugum.familyservice.media.MediaStorage;
import com.gugum.familyservice.media.S3MediaStorage.MediaStorageException;
import com.gugum.familyservice.security.UserRole;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.zip.ZipInputStream;
import org.junit.jupiter.api.Test;

class MemoryServiceTest {

    @Test
    void createsPendingAssetAndReturnsAuthenticatedUploadPath() {
        MemoryRepository memories = mock(MemoryRepository.class);
        MemoryAssetRepository assets = mock(MemoryAssetRepository.class);
        MediaStorage storage = mock(MediaStorage.class);
        CollectionAccessService collectionAccess = mock(CollectionAccessService.class);
        AlbumService albums = mock(AlbumService.class);
        Memory memory = mock(Memory.class);
        when(memory.getId()).thenReturn(42L);
        when(memory.getCollectionId()).thenReturn(1L);
        when(memories.findByIdAndDeletedAtIsNull(42L)).thenReturn(Optional.of(memory));
        when(assets.save(any(MemoryAsset.class)))
                .thenAnswer(invocation -> invocation.getArgument(0));

        MemoryService service =
                new MemoryService(memories, assets, storage, collectionAccess, albums, 1_000_000L);
        UploadUrlResponse response =
                service.initiateUpload(
                        1L,
                        42L,
                        "holiday.jpg",
                        "image/jpeg",
                        500L,
                        new RequestActor("owner@gugum.local", UserRole.OWNER));

        assertThat(response.assetId()).isNotBlank();
        assertThat(response.uploadUrl())
                .isEqualTo(
                        "/api/collections/1/memories/42/assets/" + response.assetId() + "/upload");
        assertThat(response.method()).isEqualTo("PUT");
    }

    @Test
    void schedulesPreviewGenerationAfterAValidatedUpload() throws Exception {
        MemoryRepository memories = mock(MemoryRepository.class);
        MemoryAssetRepository assets = mock(MemoryAssetRepository.class);
        MediaStorage storage = mock(MediaStorage.class);
        CollectionAccessService collectionAccess = mock(CollectionAccessService.class);
        AlbumService albums = mock(AlbumService.class);
        MediaPreviewService previews = mock(MediaPreviewService.class);
        Memory memory = mock(Memory.class);
        MemoryAsset asset = new MemoryAsset(42L, "holiday.jpg", "image/jpeg", 3L);
        String oldKey = asset.getObjectKey();
        when(memory.getCollectionId()).thenReturn(1L);
        when(memories.findUploadTargetByIdAndDeletedAtIsNull(42L)).thenReturn(Optional.of(memory));
        when(assets.lockByIdAndMemoryId(asset.getId(), 42L)).thenReturn(Optional.of(asset));
        when(assets.save(any(MemoryAsset.class)))
                .thenAnswer(invocation -> invocation.getArgument(0));
        org.mockito.Mockito.doAnswer(
                        invocation -> {
                            ((java.io.InputStream) invocation.getArgument(1))
                                    .transferTo(java.io.OutputStream.nullOutputStream());
                            return null;
                        })
                .when(storage)
                .put(any(), any(), eq(3L), eq("image/jpeg"));

        MemoryService service =
                new MemoryService(
                        memories,
                        assets,
                        storage,
                        collectionAccess,
                        albums,
                        previews,
                        1_000_000L,
                        60);
        service.upload(
                1L,
                42L,
                asset.getId(),
                3L,
                new ByteArrayInputStream(new byte[] {1, 2, 3}),
                new RequestActor("owner@gugum.local", UserRole.OWNER));

        assertThat(asset.getPreviewStatus()).isEqualTo(PreviewStatus.PENDING);
        assertThat(asset.getObjectKey()).startsWith(oldKey + ".ready-");
        verify(previews).enqueue(asset.getId());
    }

    @Test
    void rejectsMissingOrWrongLengthBeforeStorageAndRejectsRetries() throws Exception {
        MemoryRepository memories = mock(MemoryRepository.class);
        MemoryAssetRepository assets = mock(MemoryAssetRepository.class);
        MediaStorage storage = mock(MediaStorage.class);
        CollectionAccessService access = mock(CollectionAccessService.class);
        Memory memory = mock(Memory.class);
        MemoryAsset asset = new MemoryAsset(42L, "photo.jpg", "image/jpeg", 3L);
        when(memory.getCollectionId()).thenReturn(1L);
        when(memories.findUploadTargetByIdAndDeletedAtIsNull(42L)).thenReturn(Optional.of(memory));
        when(assets.lockByIdAndMemoryId(asset.getId(), 42L)).thenReturn(Optional.of(asset));
        MemoryService service =
                new MemoryService(
                        memories, assets, storage, access, mock(AlbumService.class), 100L);
        RequestActor actor = new RequestActor("owner@gugum.local", UserRole.OWNER);
        for (long size : new long[] {-1, 2, 4}) {
            assertThatThrownBy(
                            () ->
                                    service.upload(
                                            1L,
                                            42L,
                                            asset.getId(),
                                            size,
                                            new ByteArrayInputStream(new byte[0]),
                                            actor))
                    .isInstanceOf(MemoryService.InvalidAssetStateException.class);
        }
        asset.markReady(3, "image/jpeg");
        assertThatThrownBy(
                        () ->
                                service.upload(
                                        1L,
                                        42L,
                                        asset.getId(),
                                        3,
                                        new ByteArrayInputStream(new byte[3]),
                                        actor))
                .isInstanceOf(MemoryService.InvalidAssetStateException.class);
        verifyNoInteractions(storage);
    }

    @Test
    void rejectsTruncatedAndOverlongStreamsWithoutMarkingReady() throws Exception {
        for (byte[] body : List.of(new byte[2], new byte[4])) {
            MemoryRepository memories = mock(MemoryRepository.class);
            MemoryAssetRepository assets = mock(MemoryAssetRepository.class);
            MediaStorage storage = mock(MediaStorage.class);
            Memory memory = mock(Memory.class);
            MemoryAsset asset = new MemoryAsset(42L, "photo.jpg", "image/jpeg", 3L);
            when(memory.getCollectionId()).thenReturn(1L);
            when(memories.findUploadTargetByIdAndDeletedAtIsNull(42L))
                    .thenReturn(Optional.of(memory));
            when(assets.lockByIdAndMemoryId(asset.getId(), 42L)).thenReturn(Optional.of(asset));
            org.mockito.Mockito.doAnswer(
                            invocation -> {
                                ((java.io.InputStream) invocation.getArgument(1))
                                        .transferTo(java.io.OutputStream.nullOutputStream());
                                return null;
                            })
                    .when(storage)
                    .put(any(), any(), eq(3L), eq("image/jpeg"));
            MemoryService service =
                    new MemoryService(
                            memories,
                            assets,
                            storage,
                            mock(CollectionAccessService.class),
                            mock(AlbumService.class),
                            100L);
            assertThatThrownBy(
                            () ->
                                    service.upload(
                                            1L,
                                            42L,
                                            asset.getId(),
                                            3,
                                            new ByteArrayInputStream(body),
                                            new RequestActor("owner@gugum.local", UserRole.OWNER)))
                    .isInstanceOf(MemoryService.InvalidAssetStateException.class);
            assertThat(asset.getStatus()).isEqualTo(MemoryAssetStatus.PENDING_UPLOAD);
            verify(storage).delete(any());
        }
    }

    @Test
    void legacyPendingDirectUploadCannotBeCompletedWithoutAuthenticatedStreaming() {
        MemoryRepository memories = mock(MemoryRepository.class);
        MemoryAssetRepository assets = mock(MemoryAssetRepository.class);
        MediaStorage storage = mock(MediaStorage.class);
        Memory memory = mock(Memory.class);
        MemoryAsset asset = new MemoryAsset(42L, "photo.jpg", "image/jpeg", 3L);
        when(memory.getCollectionId()).thenReturn(1L);
        when(memories.findUploadTargetByIdAndDeletedAtIsNull(42L)).thenReturn(Optional.of(memory));
        when(assets.findByIdAndMemoryId(asset.getId(), 42L)).thenReturn(Optional.of(asset));
        MemoryService service =
                new MemoryService(
                        memories,
                        assets,
                        storage,
                        mock(CollectionAccessService.class),
                        mock(AlbumService.class),
                        100L);
        assertThatThrownBy(
                        () ->
                                service.completeUpload(
                                        1L,
                                        42L,
                                        asset.getId(),
                                        new RequestActor("owner@gugum.local", UserRole.OWNER)))
                .isInstanceOf(MemoryService.InvalidAssetStateException.class);
        verifyNoInteractions(storage);
    }

    @Test
    void boundsConcurrentUploads() throws Exception {
        MemoryRepository memories = mock(MemoryRepository.class);
        MemoryAssetRepository assets = mock(MemoryAssetRepository.class);
        MediaStorage storage = mock(MediaStorage.class);
        Memory memory = mock(Memory.class);
        when(memory.getCollectionId()).thenReturn(1L);
        when(memories.findUploadTargetByIdAndDeletedAtIsNull(42L)).thenReturn(Optional.of(memory));
        when(assets.lockByIdAndMemoryId(any(), eq(42L)))
                .thenAnswer(
                        call -> Optional.of(new MemoryAsset(42L, "photo.jpg", "image/jpeg", 1L)));
        var started = new java.util.concurrent.CountDownLatch(3);
        var release = new java.util.concurrent.CountDownLatch(1);
        org.mockito.Mockito.doAnswer(
                        call -> {
                            started.countDown();
                            if (!release.await(5, java.util.concurrent.TimeUnit.SECONDS))
                                throw new IllegalStateException("test timed out");
                            ((java.io.InputStream) call.getArgument(1))
                                    .transferTo(java.io.OutputStream.nullOutputStream());
                            return null;
                        })
                .when(storage)
                .put(any(), any(), eq(1L), eq("image/jpeg"));
        MemoryService service =
                new MemoryService(
                        memories,
                        assets,
                        storage,
                        mock(CollectionAccessService.class),
                        mock(AlbumService.class),
                        100L);
        RequestActor actor = new RequestActor("owner@gugum.local", UserRole.OWNER);
        var executor = java.util.concurrent.Executors.newFixedThreadPool(3);
        try {
            var futures = new java.util.ArrayList<java.util.concurrent.Future<?>>();
            for (int i = 0; i < 3; i++) {
                futures.add(
                        executor.submit(
                                () -> {
                                    service.upload(
                                            1L,
                                            42L,
                                            "asset",
                                            1,
                                            new ByteArrayInputStream(new byte[1]),
                                            actor);
                                    return null;
                                }));
            }
            assertThat(started.await(5, java.util.concurrent.TimeUnit.SECONDS)).isTrue();
            assertThatThrownBy(
                            () ->
                                    service.upload(
                                            1L,
                                            42L,
                                            "other",
                                            1,
                                            new ByteArrayInputStream(new byte[1]),
                                            actor))
                    .isInstanceOf(MemoryService.UploadCapacityException.class);
            release.countDown();
            for (var future : futures) future.get(5, java.util.concurrent.TimeUnit.SECONDS);
        } finally {
            release.countDown();
            executor.shutdownNow();
        }
    }

    @Test
    void signsOnlyTheSelectedOriginalWhenOpeningAFocusedMemory() {
        MemoryRepository memories = mock(MemoryRepository.class);
        MemoryAssetRepository assets = mock(MemoryAssetRepository.class);
        MediaStorage storage = mock(MediaStorage.class);
        CollectionAccessService collectionAccess = mock(CollectionAccessService.class);
        AlbumService albums = mock(AlbumService.class);
        Memory memory = mock(Memory.class);
        MemoryAsset first = new MemoryAsset(42L, "first.jpg", "image/jpeg", 100L);
        MemoryAsset second = new MemoryAsset(42L, "second.jpg", "image/jpeg", 100L);
        first.markReady(100L, "image/jpeg");
        second.markReady(100L, "image/jpeg");
        second.setPreviewObjectKeys(
                second.getObjectKey() + ".preview-480.webp",
                second.getObjectKey() + ".preview-1280.webp");
        second.markPreviewReady();
        when(memory.getId()).thenReturn(42L);
        when(memory.getCollectionId()).thenReturn(1L);
        when(memory.getAlbumIds()).thenReturn(java.util.Set.of(7L));
        when(memories.findByIdAndDeletedAtIsNull(42L)).thenReturn(Optional.of(memory));
        when(assets.findAllByMemoryIdOrderByCreatedAtAsc(42L)).thenReturn(List.of(first, second));
        when(albums.externalIds(1L, java.util.Set.of(7L))).thenReturn(List.of(7L));
        when(storage.createViewUrl(second.getObjectKey()))
                .thenReturn("https://media.example/second");
        when(storage.createViewUrl(second.getPreviewSmallObjectKey()))
                .thenReturn("https://media.example/second-preview");

        MemoryService service =
                new MemoryService(memories, assets, storage, collectionAccess, albums, 1_000_000L);
        MemoryResponse response =
                service.get(
                        1L,
                        42L,
                        second.getId(),
                        new RequestActor("viewer@gugum.local", UserRole.MEMBER));

        assertThat(response.assets())
                .extracting(MemoryAssetResponse::viewUrl)
                .containsExactly(null, "https://media.example/second");
        assertThat(response.assets().get(1).previewUrl())
                .isEqualTo("https://media.example/second-preview");
        assertThat(response.assets().get(1).viewUrlExpiresAt())
                .isAfter(Instant.now().plusSeconds(890));
        assertThat(response.assets().get(1).previewUrlExpiresAt())
                .isAfter(Instant.now().plusSeconds(890));
        verify(storage, times(1)).createViewUrl(second.getObjectKey());
        verify(storage, times(1)).createViewUrl(second.getPreviewSmallObjectKey());
        verify(storage, never()).createViewUrl(first.getObjectKey());
        verify(storage, never()).createDownloadUrl(any(), any());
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
        when(memories.findByIdAndDeletedAtIsNull(42L)).thenReturn(Optional.of(memory));
        when(asset.getStatus()).thenReturn(MemoryAssetStatus.READY);
        when(asset.getObjectKey()).thenReturn("families/single/memories/42/asset");
        when(asset.getOriginalFilename()).thenReturn("family photo.jpg");
        when(assets.findAllByMemoryIdOrderByCreatedAtAsc(42L)).thenReturn(List.of(asset));
        when(storage.open("families/single/memories/42/asset"))
                .thenReturn(new ByteArrayInputStream("photo-bytes".getBytes()));

        MemoryService service =
                new MemoryService(memories, assets, storage, collectionAccess, albums, 1_000_000L);
        List<MemoryService.ArchiveAsset> archiveAssets =
                service.archiveAssets(1L, List.of(42L), actor);
        ByteArrayOutputStream output = new ByteArrayOutputStream();
        service.writeArchive(archiveAssets, output);

        try (ZipInputStream archive =
                new ZipInputStream(new ByteArrayInputStream(output.toByteArray()))) {
            assertThat(archive.getNextEntry().getName()).isEqualTo("001-family photo.jpg");
            assertThat(new String(archive.readAllBytes())).isEqualTo("photo-bytes");
        }
        verify(collectionAccess).requireView(1L, actor);
    }

    @Test
    void movesDeletedMemoryToRecoverableBucketWithoutDeletingMedia() {
        MemoryRepository memories = mock(MemoryRepository.class);
        MemoryAssetRepository assets = mock(MemoryAssetRepository.class);
        MediaStorage storage = mock(MediaStorage.class);
        CollectionAccessService collectionAccess = mock(CollectionAccessService.class);
        AlbumService albums = mock(AlbumService.class);
        Memory memory = mock(Memory.class);
        RequestActor actor = new RequestActor("contributor@gugum.local", UserRole.MEMBER);
        when(memory.getCollectionId()).thenReturn(1L);
        when(memories.findByIdAndDeletedAtIsNull(42L)).thenReturn(Optional.of(memory));

        MemoryService service =
                new MemoryService(memories, assets, storage, collectionAccess, albums, 1_000_000L);
        service.delete(1L, 42L, actor);

        verify(collectionAccess).requireContribute(1L, actor);
        verify(memory).moveToDeleted(eq(actor.email()), any(), any());
        verify(memories).save(memory);
        verifyNoInteractions(storage);
        verifyNoInteractions(assets);
    }

    @Test
    void restoresRecoverableMemoryWithItsExistingAlbumMemberships() {
        MemoryRepository memories = mock(MemoryRepository.class);
        MemoryAssetRepository assets = mock(MemoryAssetRepository.class);
        MediaStorage storage = mock(MediaStorage.class);
        CollectionAccessService collectionAccess = mock(CollectionAccessService.class);
        AlbumService albums = mock(AlbumService.class);
        Memory memory = mock(Memory.class);
        RequestActor actor = new RequestActor("contributor@gugum.local", UserRole.MEMBER);
        when(memory.getId()).thenReturn(42L);
        when(memory.getCollectionId()).thenReturn(1L);
        when(memory.getAlbumIds()).thenReturn(java.util.Set.of(7L));
        when(memory.getPurgeAt()).thenReturn(Instant.now().plusSeconds(3600));
        when(memories.findLockedByCollectionIdAndIdAndDeletedAtIsNotNull(1L, 42L))
                .thenReturn(Optional.of(memory));
        when(memories.save(memory)).thenReturn(memory);
        when(albums.externalIds(1L, java.util.Set.of(7L))).thenReturn(List.of(7L));

        MemoryService service =
                new MemoryService(
                        memories,
                        assets,
                        storage,
                        collectionAccess,
                        albums,
                        null,
                        mock(FaceCommands.class),
                        1_000_000L,
                        60,
                        900);
        MemoryResponse response = service.restore(1L, 42L, actor);

        verify(collectionAccess).requireContribute(1L, actor);
        verify(memory).restore();
        assertThat(response.albumIds()).containsExactly(7L);
    }

    @Test
    void rejectsRestoreAfterTheSevenDayDeadline() {
        MemoryRepository memories = mock(MemoryRepository.class);
        MemoryAssetRepository assets = mock(MemoryAssetRepository.class);
        MediaStorage storage = mock(MediaStorage.class);
        CollectionAccessService collectionAccess = mock(CollectionAccessService.class);
        AlbumService albums = mock(AlbumService.class);
        Memory memory = mock(Memory.class);
        RequestActor actor = new RequestActor("contributor@gugum.local", UserRole.MEMBER);
        when(memory.getCollectionId()).thenReturn(1L);
        when(memory.getPurgeAt()).thenReturn(Instant.now().minusSeconds(1));
        when(memories.findLockedByCollectionIdAndIdAndDeletedAtIsNotNull(1L, 42L))
                .thenReturn(Optional.of(memory));

        MemoryService service =
                new MemoryService(
                        memories,
                        assets,
                        storage,
                        collectionAccess,
                        albums,
                        null,
                        mock(FaceCommands.class),
                        1_000_000L,
                        60,
                        900);

        org.assertj.core.api.Assertions.assertThatThrownBy(() -> service.restore(1L, 42L, actor))
                .isInstanceOf(MemoryService.DeletedMemoryExpiredException.class);
        verify(memory, never()).restore();
    }

    @Test
    void keepsMetadataWhenPermanentMediaDeletionFails() {
        MemoryRepository memories = mock(MemoryRepository.class);
        MemoryAssetRepository assets = mock(MemoryAssetRepository.class);
        MediaStorage storage = mock(MediaStorage.class);
        CollectionAccessService collectionAccess = mock(CollectionAccessService.class);
        AlbumService albums = mock(AlbumService.class);
        Memory memory = mock(Memory.class);
        MemoryAsset asset = mock(MemoryAsset.class);
        RequestActor actor = new RequestActor("contributor@gugum.local", UserRole.MEMBER);
        when(memory.getId()).thenReturn(42L);
        when(memory.getCollectionId()).thenReturn(1L);
        when(memories.findLockedByCollectionIdAndIdAndDeletedAtIsNotNull(1L, 42L))
                .thenReturn(Optional.of(memory));
        when(assets.findAllByMemoryIdOrderByCreatedAtAsc(42L)).thenReturn(List.of(asset));
        String objectKey = "families/single/memories/42/asset";
        when(asset.getObjectKey()).thenReturn(objectKey);
        doThrow(new MediaStorageException("Unavailable", new RuntimeException()))
                .when(storage)
                .delete(objectKey);

        MemoryService service =
                new MemoryService(memories, assets, storage, collectionAccess, albums, 1_000_000L);
        org.assertj.core.api.Assertions.assertThatThrownBy(
                        () -> service.permanentlyDelete(1L, 42L, actor))
                .isInstanceOf(MediaStorageException.class);

        verify(assets, never()).deleteAllByMemoryId(42L);
        verify(memories, never()).delete(memory);
    }

    @Test
    void permanentlyDeletesBothGeneratedPreviewVariantsWithTheOriginal() {
        MemoryRepository memories = mock(MemoryRepository.class);
        MemoryAssetRepository assets = mock(MemoryAssetRepository.class);
        MediaStorage storage = mock(MediaStorage.class);
        CollectionAccessService collectionAccess = mock(CollectionAccessService.class);
        AlbumService albums = mock(AlbumService.class);
        Memory memory = mock(Memory.class);
        MemoryAsset asset = mock(MemoryAsset.class);
        RequestActor actor = new RequestActor("contributor@gugum.local", UserRole.MEMBER);
        when(memory.getId()).thenReturn(42L);
        when(memory.getCollectionId()).thenReturn(1L);
        when(memories.findLockedByCollectionIdAndIdAndDeletedAtIsNotNull(1L, 42L))
                .thenReturn(Optional.of(memory));
        when(assets.findAllByMemoryIdOrderByCreatedAtAsc(42L)).thenReturn(List.of(asset));
        when(asset.getObjectKey()).thenReturn("families/single/memories/42/original");
        when(asset.getPreviewSmallObjectKey())
                .thenReturn("families/single/memories/42/original.preview-480.webp");
        when(asset.getPreviewMediumObjectKey())
                .thenReturn("families/single/memories/42/original.preview-1280.webp");

        MemoryService service =
                new MemoryService(memories, assets, storage, collectionAccess, albums, 1_000_000L);
        service.permanentlyDelete(1L, 42L, actor);

        verify(storage).delete("families/single/memories/42/original");
        verify(storage).delete("families/single/memories/42/original.preview-480.webp");
        verify(storage).delete("families/single/memories/42/original.preview-1280.webp");
    }
}
