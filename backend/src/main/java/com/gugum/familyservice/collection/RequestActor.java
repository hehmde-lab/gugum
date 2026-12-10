package com.gugum.familyservice.collection;

import com.gugum.familyservice.security.UserRole;
import com.gugum.familyservice.security.AppUserPrincipal;
import org.springframework.security.core.Authentication;

public record RequestActor(String email, UserRole role, String subject) {
    public RequestActor(String email, UserRole role) { this(email, role, null); }
    public static RequestActor from(Authentication authentication) {
        UserRole role = authentication.getAuthorities().stream()
                .map(authority -> authority.getAuthority())
                .filter(authority -> authority.startsWith("ROLE_"))
                .map(authority -> UserRole.valueOf(authority.substring(5)))
                .findFirst()
                .orElseThrow(() -> new IllegalStateException("Authenticated user has no role"));
        String subject = authentication.getPrincipal() instanceof AppUserPrincipal principal
                ? principal.user().getExternalSubject() : null;
        return new RequestActor(authentication.getName(), role, subject);
    }
}
