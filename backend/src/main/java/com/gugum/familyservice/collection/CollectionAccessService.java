package com.gugum.familyservice.collection;

import com.gugum.familyservice.security.AppUserRepository;
import com.gugum.familyservice.security.UserRole;
import java.util.List;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.stereotype.Service;

@Service
public class CollectionAccessService {
    private final MemoryCollectionRepository collections;
    private final CollectionAccessGrantRepository grants;
    private final AppUserRepository users;

    public CollectionAccessService(MemoryCollectionRepository collections, CollectionAccessGrantRepository grants,
            AppUserRepository users) {
        this.collections = collections;
        this.grants = grants;
        this.users = users;
    }

    public List<MemoryCollection> accessibleCollections(RequestActor actor) {
        return collections.findAllByOrderByGlobalDescCreatedAtAsc().stream()
                .filter(collection -> canView(collection, actor))
                .toList();
    }

    public MemoryCollection requireView(Long collectionId, RequestActor actor) {
        MemoryCollection collection = requireCollection(collectionId);
        if (!canView(collection, actor)) {
            throw new AccessDeniedException("You do not have access to this collection");
        }
        return collection;
    }

    public MemoryCollection requireContribute(Long collectionId, RequestActor actor) {
        MemoryCollection collection = requireView(collectionId, actor);
        if (!canContribute(collection, actor)) {
            throw new AccessDeniedException("You cannot add memories to this collection");
        }
        return collection;
    }

    public MemoryCollection requireManage(Long collectionId, RequestActor actor) {
        MemoryCollection collection = requireCollection(collectionId);
        if (!canManage(collection, actor)) {
            throw new AccessDeniedException("Only the collection owner can manage access");
        }
        return collection;
    }

    public CollectionAccessGrant grantUser(Long collectionId, String email, CollectionPermission permission, RequestActor actor) {
        requireManage(collectionId, actor);
        String normalizedEmail = email.trim().toLowerCase(java.util.Locale.ROOT);
        if (users.findByEmailIgnoreCase(normalizedEmail).isEmpty()) {
            throw new UnknownUserException();
        }
        if (grants.existsByCollectionIdAndUserEmailIgnoreCase(collectionId, normalizedEmail)) {
            throw new DuplicateAccessGrantException();
        }
        return grants.save(new CollectionAccessGrant(collectionId, normalizedEmail, null, permission));
    }

    public CollectionAccessGrant grantRole(Long collectionId, UserRole role, CollectionPermission permission, RequestActor actor) {
        requireManage(collectionId, actor);
        if (grants.existsByCollectionIdAndRole(collectionId, role)) {
            throw new DuplicateAccessGrantException();
        }
        return grants.save(new CollectionAccessGrant(collectionId, null, role, permission));
    }

    public List<CollectionAccessGrant> grantsForManager(Long collectionId, RequestActor actor) {
        requireManage(collectionId, actor);
        return grants.findAllByCollectionId(collectionId);
    }

    public boolean canView(MemoryCollection collection, RequestActor actor) {
        return collection.isGlobal() || collection.getCreatedByEmail().equalsIgnoreCase(actor.email())
                || matchingGrants(collection, actor).stream().anyMatch(grant -> grant.getPermission() != null);
    }

    public boolean canContribute(MemoryCollection collection, RequestActor actor) {
        return collection.isGlobal() || collection.getCreatedByEmail().equalsIgnoreCase(actor.email())
                || matchingGrants(collection, actor).stream().anyMatch(grant -> grant.getPermission().allowsContribution());
    }

    private List<CollectionAccessGrant> matchingGrants(MemoryCollection collection, RequestActor actor) {
        return grants.findAllByCollectionId(collection.getId()).stream()
                .filter(grant -> actor.email().equalsIgnoreCase(grant.getUserEmail()) || actor.role() == grant.getRole())
                .toList();
    }

    public boolean canManage(MemoryCollection collection, RequestActor actor) {
        return collection.getCreatedByEmail().equalsIgnoreCase(actor.email())
                || (collection.isGlobal() && actor.role() == UserRole.OWNER);
    }

    private MemoryCollection requireCollection(Long id) {
        return collections.findById(id).orElseThrow(CollectionNotFoundException::new);
    }

    static class CollectionNotFoundException extends RuntimeException { }
    public static class UnknownUserException extends RuntimeException { }
    public static class DuplicateAccessGrantException extends RuntimeException { }
}
