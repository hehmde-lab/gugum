package com.gugum.familyservice.collection;

import java.time.Instant;
import java.util.List;
import org.springframework.stereotype.Service;

@Service
public class CollectionService {
    private final MemoryCollectionRepository collections;
    private final CollectionAccessService access;

    public CollectionService(MemoryCollectionRepository collections, CollectionAccessService access) {
        this.collections = collections;
        this.access = access;
    }

    public List<CollectionResponse> list(RequestActor actor) {
        return access.accessibleCollections(actor).stream().map(collection -> response(collection, actor)).toList();
    }

    public CollectionResponse get(Long id, RequestActor actor) {
        return response(access.requireView(id, actor), actor);
    }

    public CollectionResponse create(String name, String description, RequestActor actor) {
        return response(collections.save(new MemoryCollection(name, description, actor.email())), actor);
    }

    public CollectionAccessResponse grantUser(Long id, String email, CollectionPermission permission, RequestActor actor) {
        return grantResponse(access.grantUser(id, email, permission, actor));
    }

    public CollectionAccessResponse grantRole(Long id, com.gugum.familyservice.security.UserRole role,
            CollectionPermission permission, RequestActor actor) {
        return grantResponse(access.grantRole(id, role, permission, actor));
    }

    public void revoke(Long collectionId, Long grantId, RequestActor actor) {
        access.revoke(collectionId, grantId, actor);
    }

    private CollectionResponse response(MemoryCollection collection, RequestActor actor) {
        boolean canManage = access.canManage(collection, actor);
        boolean canContribute = access.canContribute(collection, actor);
        List<CollectionAccessResponse> accessList = canManage
                ? access.grantsForManager(collection.getId(), actor).stream().map(this::grantResponse).toList()
                : List.of();
        return new CollectionResponse(collection.getId(), collection.getName(), collection.getDescription(), collection.isGlobal(),
                collection.getCreatedByEmail(), collection.getCreatedAt(), canManage, canContribute, accessList);
    }

    private CollectionAccessResponse grantResponse(CollectionAccessGrant grant) {
        return new CollectionAccessResponse(grant.getId(), grant.getUserEmail(),
                grant.getRole() == null ? null : grant.getRole().name(), grant.getPermission().name());
    }

    public record CollectionResponse(Long id, String name, String description, boolean global, String createdByEmail,
            Instant createdAt, boolean canManage, boolean canContribute, List<CollectionAccessResponse> accessList) { }
    public record CollectionAccessResponse(Long id, String userEmail, String role, String permission) { }
}
