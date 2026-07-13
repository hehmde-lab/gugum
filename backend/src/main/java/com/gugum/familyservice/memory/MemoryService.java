package com.gugum.familyservice.memory;

import java.util.List;
import com.gugum.familyservice.media.MediaStorage;
import org.springframework.stereotype.Service;

@Service
public class MemoryService {

    private final MemoryRepository memoryRepository;
    private final MemoryAssetRepository assetRepository;
    private final MediaStorage mediaStorage;
    private final long maxUploadBytes;

    public MemoryService(MemoryRepository memoryRepository, MemoryAssetRepository assetRepository,
            MediaStorage mediaStorage, @org.springframework.beans.factory.annotation.Value("${app.media.max-upload-bytes}") long maxUploadBytes) {
        this.memoryRepository = memoryRepository;
        this.assetRepository = assetRepository;
        this.mediaStorage = mediaStorage;
        this.maxUploadBytes = maxUploadBytes;
    }

    public MemoryResponse create(String title, String description, String createdByEmail) {
        Memory memory = memoryRepository.save(new Memory(title, description, createdByEmail));
        return toResponse(memory, List.of());
    }

    public List<MemoryResponse> list() {
        return memoryRepository.findAllByOrderByCreatedAtDesc().stream()
                .map(memory -> toResponse(memory, assetRepository.findAllByMemoryIdOrderByCreatedAtAsc(memory.getId())))
                .toList();
    }

    public UploadUrlResponse initiateUpload(Long memoryId, String filename, String contentType, long sizeBytes) {
        Memory memory = memoryRepository.findById(memoryId).orElseThrow(MemoryNotFoundException::new);
        ensureSupportedMedia(contentType, sizeBytes);
        MemoryAsset asset = assetRepository.save(new MemoryAsset(memory.getId(), filename, contentType, sizeBytes));
        return new UploadUrlResponse(asset.getId(), mediaStorage.createUploadUrl(asset.getObjectKey()), "PUT", asset.getCreatedAt().plusSeconds(900));
    }

    public MemoryAssetResponse completeUpload(Long memoryId, String assetId) {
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

    public DownloadUrlResponse downloadUrl(Long memoryId, String assetId) {
        MemoryAsset asset = assetRepository.findByIdAndMemoryId(assetId, memoryId).orElseThrow(MemoryAssetNotFoundException::new);
        if (asset.getStatus() != MemoryAssetStatus.READY) {
            throw new InvalidAssetStateException("Media is not ready to download");
        }
        return new DownloadUrlResponse(mediaStorage.createDownloadUrl(asset.getObjectKey()), asset.getCreatedAt().plusSeconds(900));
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
        return new MemoryResponse(memory.getId(), memory.getTitle(), memory.getDescription(), memory.getCreatedByEmail(),
                memory.getCreatedAt(), assets.stream().map(this::toAssetResponse).toList());
    }

    private MemoryAssetResponse toAssetResponse(MemoryAsset asset) {
        String downloadUrl = asset.getStatus() == MemoryAssetStatus.READY
                ? mediaStorage.createDownloadUrl(asset.getObjectKey()) : null;
        return new MemoryAssetResponse(asset.getId(), asset.getOriginalFilename(), asset.getContentType(),
                asset.getUploadedSizeBytes() == null ? asset.getExpectedSizeBytes() : asset.getUploadedSizeBytes(),
                asset.getStatus(), downloadUrl);
    }

    static class MemoryNotFoundException extends RuntimeException { }
    static class MemoryAssetNotFoundException extends RuntimeException { }
    static class InvalidAssetStateException extends RuntimeException {
        InvalidAssetStateException(String message) { super(message); }
    }
}
