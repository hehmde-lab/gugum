package com.gugum.familyservice.security;

import java.security.SecureRandom;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;

@Service
public class UserAccountService {
    private static final char[] TEMPORARY_PASSWORD_CHARACTERS =
            "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789".toCharArray();
    private static final int TEMPORARY_PASSWORD_LENGTH = 24;
    private static final SecureRandom SECURE_RANDOM = new SecureRandom();

    private final AppUserRepository users;
    private final PasswordEncoder passwordEncoder;

    public UserAccountService(AppUserRepository users, PasswordEncoder passwordEncoder) {
        this.users = users;
        this.passwordEncoder = passwordEncoder;
    }

    public CreatedMember createMember(String email) {
        String normalizedEmail = AppUserDetailsService.normalizeEmail(email);
        if (users.findByEmailIgnoreCase(normalizedEmail).isPresent()) {
            throw new DuplicateEmailException();
        }
        String temporaryPassword = generateTemporaryPassword();
        AppUser user = users.save(new AppUser(normalizedEmail, passwordEncoder.encode(temporaryPassword), UserRole.MEMBER));
        return new CreatedMember(user, temporaryPassword);
    }

    public java.util.List<AppUser> listUsers() {
        return users.findAllByOrderByEmailAsc();
    }

    public AppUser createOwnerIfMissing(String email, String password) {
        String normalizedEmail = AppUserDetailsService.normalizeEmail(email);
        return users.findByEmailIgnoreCase(normalizedEmail)
                .orElseGet(() -> users.save(new AppUser(normalizedEmail, passwordEncoder.encode(password), UserRole.OWNER)));
    }

    private String generateTemporaryPassword() {
        char[] password = new char[TEMPORARY_PASSWORD_LENGTH];
        for (int index = 0; index < password.length; index++) {
            password[index] = TEMPORARY_PASSWORD_CHARACTERS[SECURE_RANDOM.nextInt(TEMPORARY_PASSWORD_CHARACTERS.length)];
        }
        return new String(password);
    }

    public record CreatedMember(AppUser user, String temporaryPassword) { }

    public static class DuplicateEmailException extends RuntimeException { }
}
