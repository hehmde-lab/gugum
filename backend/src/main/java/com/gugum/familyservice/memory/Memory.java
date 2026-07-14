package com.gugum.familyservice.memory;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.Instant;

@Entity
@Table(name = "memories")
public class Memory {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(nullable = false)
    private Long collectionId;

    @Column(nullable = false)
    private Long albumId;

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

    protected Memory() {
    }

    public Memory(Long collectionId, Long albumId, String title, String description, String createdByEmail, String createdByRole) {
        this.collectionId = collectionId;
        this.albumId = albumId;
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

    public Long getAlbumId() { return albumId; }

    public Instant getCreatedAt() {
        return createdAt;
    }
}
