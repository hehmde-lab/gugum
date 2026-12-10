package com.gugum.familyservice.collection;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.Instant;

@Entity
@Table(name = "memory_collections")
public class MemoryCollection {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(nullable = false, length = 255)
    private String name;

    @Column(length = 1000)
    private String description;

    @Column(nullable = false, length = 320)
    private String createdByEmail;

    @Column(length = 128)
    private String createdBySubject;

    @Column(name = "is_global", nullable = false)
    private boolean global;

    @Column(nullable = false)
    private Instant createdAt;

    protected MemoryCollection() { }

    public MemoryCollection(String name, String description, String createdByEmail) {
        this.name = name;
        this.description = description;
        this.createdByEmail = createdByEmail;
        this.createdAt = Instant.now();
    }

    public MemoryCollection(String name, String description, String createdByEmail, String createdBySubject) {
        this(name, description, createdByEmail);
        this.createdBySubject = createdBySubject;
    }

    public Long getId() { return id; }
    public String getName() { return name; }
    public String getDescription() { return description; }
    public String getCreatedByEmail() { return createdByEmail; }
    public String getCreatedBySubject() { return createdBySubject; }
    public boolean isGlobal() { return global; }
    public Instant getCreatedAt() { return createdAt; }
}
