package com.gugum.familyservice.memory;

import jakarta.persistence.CollectionTable;
import jakarta.persistence.Column;
import jakarta.persistence.ElementCollection;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.Table;
import java.time.Instant;
import java.util.LinkedHashSet;
import java.util.Set;

@Entity
@org.hibernate.annotations.DynamicUpdate
@Table(name = "memories")
public class Memory extends org.springframework.data.domain.AbstractAggregateRoot<Memory> {
    public record VisibilityChanged(long collectionId, long memoryId) {}

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(nullable = false)
    private Long collectionId;

    @ElementCollection
    @CollectionTable(name = "memory_albums", joinColumns = @JoinColumn(name = "memory_id"))
    @Column(name = "album_id", nullable = false)
    private Set<Long> albumIds = new LinkedHashSet<>();

    @Column(nullable = false)
    private String title;

    @Column(name = "content", length = 4000)
    private String description;

    @Column(nullable = false)
    private String createdByEmail;

    @Column(nullable = false, length = 20)
    private String createdByRole;

    @Column(nullable = false)
    private Instant createdAt;

    private Instant fileModifiedAt;

    private Instant capturedAt;

    private boolean captureTimeUnzoned;

    private Instant deletedAt;

    private String deletedByEmail;

    private Instant purgeAt;

    protected Memory() {}

    public Memory(
            Long collectionId,
            Long albumId,
            String title,
            String description,
            String createdByEmail,
            String createdByRole) {
        this.collectionId = collectionId;
        this.albumIds.add(albumId);
        this.title = title;
        this.description = description;
        this.createdByEmail = createdByEmail;
        this.createdByRole = createdByRole;
        this.createdAt = Instant.now();
    }

    public Long getId() {
        return id;
    }

    public String getTitle() {
        return title;
    }

    public String getDescription() {
        return description;
    }

    public void updateDetails(String title, String description) {
        this.title = title;
        this.description = description;
    }

    public String getCreatedByEmail() {
        return createdByEmail;
    }

    public Long getCollectionId() {
        return collectionId;
    }

    public Set<Long> getAlbumIds() {
        return albumIds;
    }

    public void replaceAlbumIds(Set<Long> albumIds) {
        this.albumIds.clear();
        this.albumIds.addAll(albumIds);
    }

    void addAlbum(long target, long noAlbum) {
        if (target == noAlbum) albumIds.clear();
        else albumIds.remove(noAlbum);
        albumIds.add(target);
    }

    public Instant getCreatedAt() {
        return createdAt;
    }

    public Instant getFileModifiedAt() {
        return fileModifiedAt;
    }

    void setInitialFileDates(MemoryAsset asset) {
        fileModifiedAt = asset.getFileModifiedAt();
        if (asset.getMetadata() != null) setCaptureTime(asset.getMetadata());
    }

    public Instant getCapturedAt() {
        return capturedAt;
    }

    public boolean getCaptureTimeUnzoned() {
        return captureTimeUnzoned;
    }

    void setCaptureTime(CaptureMetadata metadata) {
        capturedAt = metadata.capturedAt();
        captureTimeUnzoned = metadata.captureTimeUnzoned();
    }

    public Instant getDeletedAt() {
        return deletedAt;
    }

    public String getDeletedByEmail() {
        return deletedByEmail;
    }

    public Instant getPurgeAt() {
        return purgeAt;
    }

    public boolean isDeleted() {
        return deletedAt != null;
    }

    public void moveToDeleted(String deletedByEmail, Instant deletedAt, Instant purgeAt) {
        registerEvent(new VisibilityChanged(collectionId, id));
        this.deletedByEmail = deletedByEmail;
        this.deletedAt = deletedAt;
        this.purgeAt = purgeAt;
    }

    public void restore() {
        registerEvent(new VisibilityChanged(collectionId, id));
        this.deletedByEmail = null;
        this.deletedAt = null;
        this.purgeAt = null;
    }
}
