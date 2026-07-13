package com.gugum.familyservice.collection;

import com.gugum.familyservice.security.UserRole;
import org.springframework.security.core.Authentication;

public record RequestActor(String email, UserRole role) {
    public static RequestActor from(Authentication authentication) {
        UserRole role = authentication.getAuthorities().stream()
                .map(authority -> authority.getAuthority())
                .filter(authority -> authority.startsWith("ROLE_"))
                .map(authority -> UserRole.valueOf(authority.substring(5)))
                .findFirst()
                .orElseThrow(() -> new IllegalStateException("Authenticated user has no role"));
        return new RequestActor(authentication.getName(), role);
    }
}
