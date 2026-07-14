package com.gugum.familyservice.album;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.Instant;

@Entity
@Table(name = "albums")
public class Album {
    @Id @GeneratedValue(strategy = GenerationType.IDENTITY) private Long id;
    @Column(nullable = false) private Long collectionId;
    @Column(nullable = false, length = 255) private String name;
    @Column(length = 1000) private String description;
    @Column(nullable = false, length = 320) private String createdByEmail;
    @Column(nullable = false) private Instant createdAt;
    protected Album() { }
    public Album(Long collectionId, String name, String description, String createdByEmail) { this.collectionId = collectionId; this.name = name; this.description = description; this.createdByEmail = createdByEmail; this.createdAt = Instant.now(); }
    public Long getId() { return id; } public Long getCollectionId() { return collectionId; } public String getName() { return name; } public String getDescription() { return description; } public String getCreatedByEmail() { return createdByEmail; } public Instant getCreatedAt() { return createdAt; }
}
