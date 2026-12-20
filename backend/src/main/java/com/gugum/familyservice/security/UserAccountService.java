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
    private final AccountProvisioning provisioning;
    private final PasswordEncoder passwordEncoder;

    public UserAccountService(
            AppUserRepository users,
            PasswordEncoder passwordEncoder,
            AccountProvisioning provisioning) {
        this.provisioning = provisioning;
        this.users = users;
        this.passwordEncoder = passwordEncoder;
    }

    public CreatedMember createMember(String email) {
        String normalizedEmail = AppUserDetailsService.normalizeEmail(email);
        if (users.findByEmailIgnoreCase(normalizedEmail).isPresent()) {
            throw new DuplicateEmailException();
        }
        String temporaryPassword = generateTemporaryPassword();
        AppUser user =
                provisioning.create(
                        new AppUser(
                                normalizedEmail,
                                passwordEncoder.encode(temporaryPassword),
                                UserRole.MEMBER));
        return new CreatedMember(user, temporaryPassword);
    }

    /** Create only a local reference; a collision is denied rather than linked by email. */
    public synchronized AppUser platformPrincipal(
            String email, String subject, String displayName) {
        var existing = users.findByExternalSubject(subject);
        if (existing.isPresent()) {
            AppUser user = existing.get();
            if (user.isEnabled()
                    && displayName != null
                    && !displayName.equals(user.getDisplayName())) {
                if (users.updateDisplayName(subject, displayName) != 1) {
                    throw new org.springframework.security.access.AccessDeniedException(
                            "Account unavailable");
                }
                user.setDisplayName(displayName);
            }
            return provisioning.ensurePhone(user);
        }
        String normalized = AppUserDetailsService.normalizeEmail(email);
        if (users.findByEmailIgnoreCase(normalized).isPresent()) {
            return users.findByExternalSubject(subject)
                    .filter(found -> subject.equals(found.getExternalSubject()))
                    .map(provisioning::ensurePhone)
                    .orElseThrow(DuplicateEmailException::new);
        }
        AppUser user = new AppUser(normalized, "!", UserRole.MEMBER);
        user.setExternalSubject(subject);
        user.setDisplayName(displayName);
        try {
            return provisioning.create(user);
        } catch (org.springframework.dao.DataIntegrityViolationException ex) {
            // A different replica may have inserted the same subject. Never recover by email.
            return users.findByExternalSubject(subject)
                    .filter(found -> subject.equals(found.getExternalSubject()))
                    .map(provisioning::ensurePhone)
                    .orElseThrow(() -> ex);
        }
    }

    public java.util.List<AppUser> listUsers() {
        return users.findAllByOrderByEmailAsc();
    }

    public AppUser createOwnerIfMissing(String email, String password) {
        String normalizedEmail = AppUserDetailsService.normalizeEmail(email);
        return users.findByEmailIgnoreCase(normalizedEmail)
                .map(provisioning::ensurePhone)
                .orElseGet(
                        () ->
                                provisioning.create(
                                        new AppUser(
                                                normalizedEmail,
                                                passwordEncoder.encode(password),
                                                UserRole.OWNER)));
    }

    private String generateTemporaryPassword() {
        char[] password = new char[TEMPORARY_PASSWORD_LENGTH];
        for (int index = 0; index < password.length; index++) {
            password[index] =
                    TEMPORARY_PASSWORD_CHARACTERS[
                            SECURE_RANDOM.nextInt(TEMPORARY_PASSWORD_CHARACTERS.length)];
        }
        return new String(password);
    }

    public record CreatedMember(AppUser user, String temporaryPassword) {}

    public static class DuplicateEmailException extends RuntimeException {}
}
