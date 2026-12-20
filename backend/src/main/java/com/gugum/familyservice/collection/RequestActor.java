package com.gugum.familyservice.collection;

import com.gugum.familyservice.security.AppUserPrincipal;
import com.gugum.familyservice.security.UserRole;
import org.springframework.security.core.Authentication;

public record RequestActor(String email, UserRole role, String subject, Long accountId) {
    public RequestActor(String email, UserRole role, String subject) {
        this(email, role, subject, null);
    }

    public RequestActor(String email, UserRole role) {
        this(email, role, null);
    }

    public static RequestActor from(Authentication authentication) {
        UserRole role =
                authentication.getAuthorities().stream()
                        .map(authority -> authority.getAuthority())
                        .filter(authority -> authority.startsWith("ROLE_"))
                        .map(authority -> UserRole.valueOf(authority.substring(5)))
                        .findFirst()
                        .orElseThrow(
                                () -> new IllegalStateException("Authenticated user has no role"));
        var user =
                authentication.getPrincipal() instanceof AppUserPrincipal principal
                        ? principal.user()
                        : null;
        return new RequestActor(
                authentication.getName(),
                role,
                user == null ? null : user.getExternalSubject(),
                user == null ? null : user.getId());
    }
}
