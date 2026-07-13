package com.gugum.familyservice.security;

import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;

@Service
public class UserAccountService {
    private final AppUserRepository users;
    private final PasswordEncoder passwordEncoder;

    public UserAccountService(AppUserRepository users, PasswordEncoder passwordEncoder) {
        this.users = users;
        this.passwordEncoder = passwordEncoder;
    }

    public AppUser createMember(String email, String password) {
        String normalizedEmail = AppUserDetailsService.normalizeEmail(email);
        if (users.findByEmailIgnoreCase(normalizedEmail).isPresent()) {
            throw new DuplicateEmailException();
        }
        return users.save(new AppUser(normalizedEmail, passwordEncoder.encode(password), UserRole.MEMBER));
    }

    public java.util.List<AppUser> listUsers() {
        return users.findAllByOrderByEmailAsc();
    }

    public AppUser createOwnerIfMissing(String email, String password) {
        String normalizedEmail = AppUserDetailsService.normalizeEmail(email);
        return users.findByEmailIgnoreCase(normalizedEmail)
                .orElseGet(() -> users.save(new AppUser(normalizedEmail, passwordEncoder.encode(password), UserRole.OWNER)));
    }

    public static class DuplicateEmailException extends RuntimeException { }
}
