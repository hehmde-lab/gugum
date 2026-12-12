package com.gugum.familyservice.collection;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import com.gugum.familyservice.security.AppUser;
import com.gugum.familyservice.security.AppUserRepository;
import com.gugum.familyservice.security.UserRole;
import java.util.List;
import org.junit.jupiter.api.Test;

class PlatformDirectoryTest {
    @Test
    void onlyPreviouslyAuthenticatedPlatformAccountsAppear() {
        var users = mock(AppUserRepository.class);
        var platform = new AppUser("platform@example.test", "!", UserRole.MEMBER);
        platform.setExternalSubject("a".repeat(64));
        var local = new AppUser("local@example.test", "!", UserRole.MEMBER);
        when(users.findAllByOrderByEmailAsc()).thenReturn(List.of(platform, local));
        var result = new PlatformDirectory(users).eligibleUsers();
        assertEquals(1, result.size());
        assertEquals(platform.getExternalSubject(), result.getFirst().subject());
    }
}
