package com.gugum.familyservice.collection;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import java.util.List;
import java.util.Optional;
import com.gugum.familyservice.security.AppUserRepository;
import com.gugum.familyservice.security.UserRole;
import org.junit.jupiter.api.Test;

class PlatformCollectionIdentityTest {
    private final MemoryCollectionRepository collections = mock(MemoryCollectionRepository.class);
    private final CollectionAccessGrantRepository grants = mock(CollectionAccessGrantRepository.class);
    private final AppUserRepository users = mock(AppUserRepository.class);
    private final CollectionAccessService service = new CollectionAccessService(collections, grants, users);
    private final String owner = "a".repeat(64), member = "b".repeat(64), other = "c".repeat(64);

    @Test
    void platformOwnershipAndGrantsNeverFollowReusedEmail() {
        var collection = new MemoryCollection("Private", "", "same@example.test", owner);
        when(grants.findAllByCollectionId(null)).thenReturn(List.of(
                new CollectionAccessGrant(null, "member@example.test", member, null, CollectionPermission.VIEW)));
        assertTrue(service.canManage(collection, new RequestActor("renamed@example.test", UserRole.MEMBER, owner)));
        assertFalse(service.canManage(collection, new RequestActor("same@example.test", UserRole.MEMBER, other)));
        assertTrue(service.canView(collection, new RequestActor("new@example.test", UserRole.MEMBER, member)));
        assertFalse(service.canView(collection, new RequestActor("member@example.test", UserRole.MEMBER, other)));
        assertFalse(service.canView(collection, new RequestActor("member@example.test", UserRole.MEMBER)));
    }

    @Test
    void onlyManagerCanDiscoverAndGrantToCurrentlyEligibleSubject() {
        var collection = new MemoryCollection("Private", "", "owner@example.test", owner);
        when(collections.findById(1L)).thenReturn(Optional.of(collection));
        when(grants.findAllByCollectionId(1L)).thenReturn(List.of());
        PlatformDirectory directory = mock(PlatformDirectory.class);
        when(directory.eligibleUsers()).thenReturn(List.of(new PlatformDirectory.Entry(member, "member@example.test", "Member")));
        service.setPlatformDirectory(directory);
        var ownerActor = new RequestActor("owner@example.test", UserRole.MEMBER, owner);
        var otherActor = new RequestActor("other@example.test", UserRole.MEMBER, other);
        assertThrows(org.springframework.security.access.AccessDeniedException.class, () -> service.eligibleUsers(1L, otherActor));
        verifyNoInteractions(directory);
        assertThrows(CollectionAccessService.UnknownUserException.class,
                () -> service.grantSubject(1L, other, CollectionPermission.VIEW, ownerActor));
        service.grantSubject(1L, member, CollectionPermission.VIEW, ownerActor);
        verify(grants).save(argThat(grant -> member.equals(grant.getUserSubject())));
    }

    @Test
    void directoryFailureDoesNotGrant() {
        var collection = new MemoryCollection("Private", "", "owner@example.test", owner);
        when(collections.findById(1L)).thenReturn(Optional.of(collection));
        PlatformDirectory directory = mock(PlatformDirectory.class);
        when(directory.eligibleUsers()).thenThrow(new org.springframework.web.server.ResponseStatusException(
                org.springframework.http.HttpStatus.SERVICE_UNAVAILABLE));
        service.setPlatformDirectory(directory);
        assertThrows(org.springframework.web.server.ResponseStatusException.class,
                () -> service.grantSubject(1L, member, CollectionPermission.VIEW,
                        new RequestActor("owner@example.test", UserRole.MEMBER, owner)));
        verify(grants, never()).save(any());
    }
}
