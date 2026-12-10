package com.gugum.familyservice.collection;

import com.gugum.familyservice.security.UserRole;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.Instant;

@Entity
@Table(name = "collection_access_grants")
public class CollectionAccessGrant {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(nullable = false)
    private Long collectionId;

    @Column(length = 320)
    private String userEmail;

    @Column(length = 128)
    private String userSubject;

    @Enumerated(EnumType.STRING)
    @Column(length = 20)
    private UserRole role;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 20)
    private CollectionPermission permission;

    @Column(nullable = false)
    private Instant createdAt;

    protected CollectionAccessGrant() { }

    public CollectionAccessGrant(Long collectionId, String userEmail, UserRole role, CollectionPermission permission) {
        this.collectionId = collectionId;
        this.userEmail = userEmail;
        this.role = role;
        this.permission = permission;
        this.createdAt = Instant.now();
    }

    public CollectionAccessGrant(Long collectionId, String userEmail, String userSubject, UserRole role, CollectionPermission permission) {
        this(collectionId, userEmail, role, permission);
        this.userSubject = userSubject;
    }

    public Long getId() { return id; }
    public Long getCollectionId() { return collectionId; }
    public String getUserEmail() { return userEmail; }
    public String getUserSubject() { return userSubject; }
    public UserRole getRole() { return role; }
    public CollectionPermission getPermission() { return permission; }
}
