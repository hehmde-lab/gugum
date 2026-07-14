package com.gugum.familyservice.memory;

import java.util.List;
import com.gugum.familyservice.collection.CollectionAccessService;
import com.gugum.familyservice.album.AlbumService;
import com.gugum.familyservice.collection.RequestActor;
import com.gugum.familyservice.media.MediaStorage;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class MemoryService {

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
        albums.requireInCollection(collectionId, albumId, actor);
        Memory memory = memoryRepository.save(new Memory(collectionId, albumId, title, description, actor.email(), actor.role().name()));
        return toResponse(memory, List.of());
    }

    public List<MemoryResponse> list(Long collectionId, RequestActor actor) {
        collectionAccess.requireView(collectionId, actor);
        return memoryRepository.findAllByCollectionIdOrderByCreatedAtDesc(collectionId).stream()
                .map(memory -> toResponse(memory, assetRepository.findAllByMemoryIdOrderByCreatedAtAsc(memory.getId())))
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

    @Transactional
    public void delete(Long collectionId, Long memoryId, RequestActor actor) {
        collectionAccess.requireContribute(collectionId, actor);
        Memory memory = memoryInCollection(collectionId, memoryId);
        List<MemoryAsset> assets = assetRepository.findAllByMemoryIdOrderByCreatedAtAsc(memoryId);
        for (MemoryAsset asset : assets) {
            if (asset.getStatus() == MemoryAssetStatus.READY) {
                mediaStorage.delete(asset.getObjectKey());
            }
        }
        assetRepository.deleteAllByMemoryId(memoryId);
        memoryRepository.delete(memory);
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
        return new MemoryResponse(memory.getId(), memory.getAlbumId(), memory.getTitle(), memory.getDescription(), memory.getCreatedByEmail(),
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

    private Memory memoryInCollection(Long collectionId, Long memoryId) {
        Memory memory = memoryRepository.findById(memoryId).orElseThrow(MemoryNotFoundException::new);
        if (!collectionId.equals(memory.getCollectionId())) {
            throw new MemoryNotFoundException();
        }
        return memory;
    }

    static class MemoryNotFoundException extends RuntimeException { }
    static class MemoryAssetNotFoundException extends RuntimeException { }
    static class InvalidAssetStateException extends RuntimeException {
        InvalidAssetStateException(String message) { super(message); }
    }
}
