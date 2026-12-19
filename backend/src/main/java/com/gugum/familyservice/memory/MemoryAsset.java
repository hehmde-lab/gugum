package com.gugum.familyservice.memory;

import jakarta.persistence.Column;
import jakarta.persistence.Embedded;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.Instant;
import java.util.UUID;

@Entity
@org.hibernate.annotations.DynamicUpdate
@Table(name = "memory_assets")
public class MemoryAsset {

    static final String MANAGED_PENDING_SUFFIX = ".managed-pending";
    static final String INITIAL_PENDING_SUFFIX = ".initial-pending";

    @Id
    @Column(length = 36)
    private String id;

    @Column(nullable = false)
    private Long memoryId;

    @Column(nullable = false, unique = true, length = 512)
    private String objectKey;

    @Column(nullable = false, length = 512)
    private String originalFilename;

    @Column(nullable = false, length = 255)
    private String contentType;

    @Column(nullable = false)
    private long expectedSizeBytes;

    private Long uploadedSizeBytes;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 32)
    private MemoryAssetStatus status;

    @Column(nullable = false)
    private Instant createdAt;

    private Instant fileModifiedAt;

    Instant getFileModifiedAt() {
        return fileModifiedAt;
    }

    void setFileModifiedAt(Instant time) {
        fileModifiedAt = CaptureMetadata.validMediaTime(time);
    }

    @Embedded private CaptureMetadata metadata;

    CaptureMetadata getMetadata() {
        return metadata;
    }

    void setMetadata(CaptureMetadata metadata) {
        this.metadata = metadata;
    }

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 32)
    private PreviewStatus previewStatus;

    @Column(length = 512)
    private String previewSmallObjectKey;

    @Column(length = 512)
    private String previewMediumObjectKey;

    protected MemoryAsset() {}

    public MemoryAsset(
            Long memoryId, String originalFilename, String contentType, long expectedSizeBytes) {
        this(memoryId, originalFilename, contentType, expectedSizeBytes, MANAGED_PENDING_SUFFIX);
    }

    static MemoryAsset initialUpload(
            Long memoryId, String filename, String contentType, long sizeBytes) {
        return new MemoryAsset(memoryId, filename, contentType, sizeBytes, INITIAL_PENDING_SUFFIX);
    }

    private MemoryAsset(
            Long memoryId,
            String originalFilename,
            String contentType,
            long expectedSizeBytes,
            String suffix) {
        this.id = UUID.randomUUID().toString();
        this.memoryId = memoryId;
        this.objectKey = objectKeyPrefix() + suffix;
        this.originalFilename = originalFilename;
        this.contentType = contentType;
        this.expectedSizeBytes = expectedSizeBytes;
        this.status = MemoryAssetStatus.PENDING_UPLOAD;
        this.previewStatus = PreviewStatus.NOT_REQUESTED;
        this.createdAt = Instant.now();
    }

    private String objectKeyPrefix() {
        return "families/single/memories/" + memoryId + "/" + id;
    }

    boolean isInitialDraft() {
        return status == MemoryAssetStatus.PENDING_UPLOAD
                && objectKey.equals(objectKeyPrefix() + INITIAL_PENDING_SUFFIX);
    }

    public void markReady(long uploadedSizeBytes, String uploadedContentType) {
        this.uploadedSizeBytes = uploadedSizeBytes;
        if (uploadedContentType != null && !uploadedContentType.isBlank()) {
            this.contentType = uploadedContentType;
        }
        this.status = MemoryAssetStatus.READY;
        this.previewStatus = PreviewStatus.PENDING;
    }

    public void setObjectKey(String objectKey) {
        this.objectKey = objectKey;
    }

    public void markPreviewProcessing() {
        this.previewStatus = PreviewStatus.PROCESSING;
    }

    public void markPreviewReady() {
        this.previewStatus = PreviewStatus.READY;
    }

    public void markPreviewFailed() {
        this.previewStatus = PreviewStatus.FAILED;
    }

    public void setPreviewObjectKeys(String smallObjectKey, String mediumObjectKey) {
        this.previewSmallObjectKey = smallObjectKey;
        this.previewMediumObjectKey = mediumObjectKey;
    }

    public String getId() {
        return id;
    }

    public Long getMemoryId() {
        return memoryId;
    }

    public String getObjectKey() {
        return objectKey;
    }

    public String getOriginalFilename() {
        return originalFilename;
    }

    public String getContentType() {
        return contentType;
    }

    public long getExpectedSizeBytes() {
        return expectedSizeBytes;
    }

    public Long getUploadedSizeBytes() {
        return uploadedSizeBytes;
    }

    public MemoryAssetStatus getStatus() {
        return status;
    }

    public Instant getCreatedAt() {
        return createdAt;
    }

    public PreviewStatus getPreviewStatus() {
        return previewStatus;
    }

    public String getPreviewSmallObjectKey() {
        return previewSmallObjectKey;
    }

    public String getPreviewMediumObjectKey() {
        return previewMediumObjectKey;
    }
}
