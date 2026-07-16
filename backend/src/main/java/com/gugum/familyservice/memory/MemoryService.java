package com.gugum.familyservice.memory;

import java.util.List;
import java.util.LinkedHashSet;
import java.util.Set;
import java.util.zip.Deflater;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import com.gugum.familyservice.collection.CollectionAccessService;
import com.gugum.familyservice.album.AlbumService;
import com.gugum.familyservice.collection.RequestActor;
import com.gugum.familyservice.media.MediaStorage;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class MemoryService {

    private static final long DELETED_MEMORY_RETENTION_DAYS = 7;

    private final MemoryRepository memoryRepository;
    private final MemoryAssetRepository assetRepository;
    private final MediaStorage mediaStorage;
    private final CollectionAccessService collectionAccess;
    private final AlbumService albums;
    private final long maxUploadBytes;

    public MemoryService(MemoryRepository memoryRepository, MemoryAssetRepository assetRepository,
            MediaStorage mediaStorage, CollectionAccessService collectionAccess, AlbumService albums,
            @org.springframework.beans.factory.annotation.Value("${app.media.max-upload-bytes}") long maxUploadBytes) {
        this.memoryRepository = memoryRepository;
        this.assetRepository = assetRepository;
        this.mediaStorage = mediaStorage;
        this.collectionAccess = collectionAccess;
        this.albums = albums;
        this.maxUploadBytes = maxUploadBytes;
    }

    public MemoryResponse create(Long collectionId, Long albumId, String title, String description, RequestActor actor) {
        collectionAccess.requireContribute(collectionId, actor);
        Long persistedAlbumId = albums.requireInCollection(collectionId, albumId, actor);
        Memory memory = memoryRepository.save(new Memory(collectionId, persistedAlbumId, title, description, actor.email(), actor.role().name()));
        return toResponse(memory, List.of());
    }

    public List<MemoryResponse> list(Long collectionId, RequestActor actor) {
        collectionAccess.requireView(collectionId, actor);
        return memoryRepository.findAllByCollectionIdAndDeletedAtIsNullOrderByCreatedAtDesc(collectionId).stream()
                .map(memory -> toResponse(memory, assetRepository.findAllByMemoryIdOrderByCreatedAtAsc(memory.getId())))
                .toList();
    }

    public List<DeletedMemoryResponse> listDeleted(Long collectionId, RequestActor actor) {
        collectionAccess.requireContribute(collectionId, actor);
        return memoryRepository.findAllByCollectionIdAndDeletedAtIsNotNullOrderByDeletedAtDesc(collectionId).stream()
                .map(memory -> toDeletedResponse(memory,
                        assetRepository.findAllByMemoryIdOrderByCreatedAtAsc(memory.getId())))
                .toList();
    }

    @Transactional
    public MemoryResponse update(Long collectionId, Long memoryId, String title, String description, RequestActor actor) {
        collectionAccess.requireContribute(collectionId, actor);
        Memory memory = memoryInCollection(collectionId, memoryId);
        memory.updateDetails(title, description);
        Memory updated = memoryRepository.save(memory);
        return toResponse(updated, assetRepository.findAllByMemoryIdOrderByCreatedAtAsc(memoryId));
    }

    @Transactional
    public MemoryResponse updateAlbumMembership(Long collectionId, Long memoryId, Long targetAlbumId,
            AlbumMembershipOperation operation, RequestActor actor) {
        collectionAccess.requireContribute(collectionId, actor);
        Memory memory = memoryInCollection(collectionId, memoryId);
        Long target = albums.requireInCollection(collectionId, targetAlbumId, actor);
        Long noAlbum = albums.noAlbumId(collectionId);
        Set<Long> memberships = new LinkedHashSet<>(memory.getAlbumIds());

        switch (operation) {
            case ADD -> {
                if (target.equals(noAlbum)) {
                    memberships.clear();
                    memberships.add(noAlbum);
                } else {
                    memberships.remove(noAlbum);
                    memberships.add(target);
                }
            }
            case MOVE -> {
                memberships.clear();
                memberships.add(target);
            }
            case REMOVE_FROM_ALBUM -> {
                if (target.equals(noAlbum) || !memberships.remove(target)) {
                    throw new InvalidAlbumMembershipException("Memory is not assigned to this album");
                }
                if (memberships.isEmpty()) memberships.add(noAlbum);
            }
        }

        memory.replaceAlbumIds(memberships);
        return toResponse(memoryRepository.save(memory), assetRepository.findAllByMemoryIdOrderByCreatedAtAsc(memoryId));
    }

    public UploadUrlResponse initiateUpload(Long collectionId, Long memoryId, String filename, String contentType, long sizeBytes,
            RequestActor actor) {
        collectionAccess.requireContribute(collectionId, actor);
        Memory memory = memoryInCollection(collectionId, memoryId);
        ensureSupportedMedia(contentType, sizeBytes);
        MemoryAsset asset = assetRepository.save(new MemoryAsset(memory.getId(), filename, contentType, sizeBytes));
        return new UploadUrlResponse(asset.getId(), mediaStorage.createUploadUrl(asset.getObjectKey()), "PUT", asset.getCreatedAt().plusSeconds(900));
    }

    public MemoryAssetResponse completeUpload(Long collectionId, Long memoryId, String assetId, RequestActor actor) {
        collectionAccess.requireContribute(collectionId, actor);
        memoryInCollection(collectionId, memoryId);
        MemoryAsset asset = assetRepository.findByIdAndMemoryId(assetId, memoryId).orElseThrow(MemoryAssetNotFoundException::new);
        if (asset.getStatus() == MemoryAssetStatus.READY) {
            return toAssetResponse(asset);
        }
        MediaStorage.StoredObject uploaded = mediaStorage.stat(asset.getObjectKey());
        if (uploaded.sizeBytes() != asset.getExpectedSizeBytes()) {
            throw new InvalidAssetStateException("Uploaded file size does not match the expected size");
        }
        asset.markReady(uploaded.sizeBytes(), uploaded.contentType());
        return toAssetResponse(assetRepository.save(asset));
    }

    public DownloadUrlResponse downloadUrl(Long collectionId, Long memoryId, String assetId, RequestActor actor) {
        collectionAccess.requireView(collectionId, actor);
        memoryInCollection(collectionId, memoryId);
        MemoryAsset asset = assetRepository.findByIdAndMemoryId(assetId, memoryId).orElseThrow(MemoryAssetNotFoundException::new);
        if (asset.getStatus() != MemoryAssetStatus.READY) {
            throw new InvalidAssetStateException("Media is not ready to download");
        }
        return new DownloadUrlResponse(mediaStorage.createDownloadUrl(asset.getObjectKey(), asset.getOriginalFilename()),
                asset.getCreatedAt().plusSeconds(900));
    }

    public List<ArchiveAsset> archiveAssets(Long collectionId, List<Long> memoryIds, RequestActor actor) {
        collectionAccess.requireView(collectionId, actor);
        List<ArchiveAsset> assets = new LinkedHashSet<>(memoryIds).stream()
                .map(memoryId -> memoryInCollection(collectionId, memoryId))
                .flatMap(memory -> assetRepository.findAllByMemoryIdOrderByCreatedAtAsc(memory.getId()).stream())
                .filter(asset -> asset.getStatus() == MemoryAssetStatus.READY)
                .map(asset -> new ArchiveAsset(asset.getObjectKey(), asset.getOriginalFilename()))
                .toList();
        if (assets.isEmpty()) {
            throw new InvalidAssetStateException("No selected media is ready to download");
        }
        return assets;
    }

    public void writeArchive(List<ArchiveAsset> assets, OutputStream output) throws IOException {
        try (ZipOutputStream archive = new ZipOutputStream(output)) {
            archive.setLevel(Deflater.NO_COMPRESSION);
            int index = 1;
            for (ArchiveAsset asset : assets) {
                archive.putNextEntry(new ZipEntry(String.format("%03d-%s", index++, safeArchiveFilename(asset.filename()))));
                try (InputStream media = mediaStorage.open(asset.objectKey())) {
                    media.transferTo(archive);
                }
                archive.closeEntry();
            }
        }
    }

    @Transactional
    public void delete(Long collectionId, Long memoryId, RequestActor actor) {
        collectionAccess.requireContribute(collectionId, actor);
        Memory memory = memoryInCollection(collectionId, memoryId);
        Instant deletedAt = Instant.now();
        memory.moveToDeleted(actor.email(), deletedAt, deletedAt.plus(DELETED_MEMORY_RETENTION_DAYS, ChronoUnit.DAYS));
        memoryRepository.save(memory);
    }

    @Transactional
    public MemoryResponse restore(Long collectionId, Long memoryId, RequestActor actor) {
        collectionAccess.requireContribute(collectionId, actor);
        Memory memory = deletedMemoryInCollection(collectionId, memoryId);
        if (!memory.getPurgeAt().isAfter(Instant.now())) {
            throw new DeletedMemoryExpiredException();
        }
        if (memory.getAlbumIds().isEmpty()) {
            memory.replaceAlbumIds(Set.of(albums.noAlbumId(collectionId)));
        }
        memory.restore();
        return toResponse(memoryRepository.save(memory),
                assetRepository.findAllByMemoryIdOrderByCreatedAtAsc(memoryId));
    }

    @Transactional
    public void permanentlyDelete(Long collectionId, Long memoryId, RequestActor actor) {
        collectionAccess.requireContribute(collectionId, actor);
        deletePermanently(deletedMemoryInCollection(collectionId, memoryId));
    }

    @Transactional
    public void purgeExpired(Long memoryId, Instant cleanupTime) {
        Memory memory = memoryRepository.findByIdAndDeletedAtIsNotNull(memoryId)
                .orElseThrow(MemoryNotFoundException::new);
        if (memory.getPurgeAt().isAfter(cleanupTime)) {
            return;
        }
        deletePermanently(memory);
    }

    private void ensureSupportedMedia(String contentType, long sizeBytes) {
        if (sizeBytes > maxUploadBytes) {
            throw new InvalidAssetStateException("Media exceeds the configured upload size limit");
        }
        if (!contentType.startsWith("image/") && !contentType.startsWith("video/")) {
            throw new InvalidAssetStateException("Only image and video uploads are supported");
        }
    }

    private MemoryResponse toResponse(Memory memory, List<MemoryAsset> assets) {
        return new MemoryResponse(memory.getId(), albums.externalIds(memory.getCollectionId(), memory.getAlbumIds()), memory.getTitle(), memory.getDescription(), memory.getCreatedByEmail(),
                memory.getCreatedAt(), assets.stream().map(this::toAssetResponse).toList());
    }

    private MemoryAssetResponse toAssetResponse(MemoryAsset asset) {
        String viewUrl = asset.getStatus() == MemoryAssetStatus.READY
                ? mediaStorage.createViewUrl(asset.getObjectKey()) : null;
        String downloadUrl = asset.getStatus() == MemoryAssetStatus.READY
                ? mediaStorage.createDownloadUrl(asset.getObjectKey(), asset.getOriginalFilename()) : null;
        return new MemoryAssetResponse(asset.getId(), asset.getOriginalFilename(), asset.getContentType(),
                asset.getUploadedSizeBytes() == null ? asset.getExpectedSizeBytes() : asset.getUploadedSizeBytes(),
                asset.getStatus(), viewUrl, downloadUrl);
    }

    private DeletedMemoryResponse toDeletedResponse(Memory memory, List<MemoryAsset> assets) {
        return new DeletedMemoryResponse(memory.getId(),
                albums.externalIds(memory.getCollectionId(), memory.getAlbumIds()),
                memory.getTitle(), memory.getDescription(), memory.getCreatedByEmail(), memory.getCreatedAt(),
                memory.getDeletedByEmail(), memory.getDeletedAt(), memory.getPurgeAt(),
                assets.stream().map(this::toAssetResponse).toList());
    }

    private Memory memoryInCollection(Long collectionId, Long memoryId) {
        Memory memory = memoryRepository.findByIdAndDeletedAtIsNull(memoryId).orElseThrow(MemoryNotFoundException::new);
        if (!collectionId.equals(memory.getCollectionId())) {
            throw new MemoryNotFoundException();
        }
        return memory;
    }

    private Memory deletedMemoryInCollection(Long collectionId, Long memoryId) {
        Memory memory = memoryRepository.findByIdAndDeletedAtIsNotNull(memoryId)
                .orElseThrow(MemoryNotFoundException::new);
        if (!collectionId.equals(memory.getCollectionId())) {
            throw new MemoryNotFoundException();
        }
        return memory;
    }

    private void deletePermanently(Memory memory) {
        List<MemoryAsset> assets = assetRepository.findAllByMemoryIdOrderByCreatedAtAsc(memory.getId());
        for (MemoryAsset asset : assets) {
            mediaStorage.delete(asset.getObjectKey());
        }
        assetRepository.deleteAllByMemoryId(memory.getId());
        memoryRepository.delete(memory);
    }

    private String safeArchiveFilename(String filename) {
        return filename.replaceAll("[\\\\/:*?\"<>|\\r\\n]", "_");
    }

    record ArchiveAsset(String objectKey, String filename) { }

    static class MemoryNotFoundException extends RuntimeException { }
    static class MemoryAssetNotFoundException extends RuntimeException { }
    static class InvalidAssetStateException extends RuntimeException {
        InvalidAssetStateException(String message) { super(message); }
    }
    static class InvalidAlbumMembershipException extends RuntimeException {
        InvalidAlbumMembershipException(String message) { super(message); }
    }
    static class DeletedMemoryExpiredException extends RuntimeException { }
}
