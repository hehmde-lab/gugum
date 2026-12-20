package com.gugum.familyservice.security;

import com.gugum.familyservice.album.AlbumService;
import com.gugum.familyservice.collection.MemoryCollection;
import com.gugum.familyservice.collection.MemoryCollectionRepository;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
class AccountProvisioning {
    private final AppUserRepository users;
    private final MemoryCollectionRepository collections;
    private final AlbumService albums;
    private final jakarta.persistence.EntityManager entityManager;

    AccountProvisioning(
            AppUserRepository users,
            MemoryCollectionRepository collections,
            AlbumService albums,
            jakarta.persistence.EntityManager entityManager) {
        this.entityManager = entityManager;
        this.users = users;
        this.collections = collections;
        this.albums = albums;
    }

    // An insert race must roll back this entire transaction before a lookup by stable subject.
    @Transactional
    public AppUser create(AppUser account) {
        var user = users.saveAndFlush(account);
        createPhone(user);
        return user;
    }

    @Transactional
    public AppUser ensurePhone(AppUser account) {
        if (!account.isEnabled() || collections.existsByPhoneOwnerId(account.getId()))
            return account;
        // Serialize repair across replicas and recheck after acquiring the lock.
        var user =
                entityManager.find(
                        AppUser.class,
                        account.getId(),
                        jakarta.persistence.LockModeType.PESSIMISTIC_WRITE);
        if (user == null || !user.isEnabled())
            throw new org.springframework.security.access.AccessDeniedException(
                    "Account unavailable");
        if (!collections.existsByPhoneOwnerId(user.getId())) createPhone(user);
        return account;
    }

    private void createPhone(AppUser user) {
        var phone = collections.save(MemoryCollection.phone(user));
        albums.createNoAlbum(phone.getId(), user.getEmail());
    }
}
