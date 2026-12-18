package com.gugum.familyservice.security;

import java.util.List;
import org.springframework.context.annotation.Profile;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@Profile("platform")
@RequestMapping("/api/users")
public class PlatformUserAccountController {
    private final UserAccountService accounts;

    public PlatformUserAccountController(UserAccountService accounts) {
        this.accounts = accounts;
    }

    @GetMapping
    public List<UserResponse> list() {
        return accounts.listUsers().stream()
                .filter(user -> user.getExternalSubject() != null)
                .map(PlatformUserAccountController::response)
                .toList();
    }

    private static UserResponse response(AppUser user) {
        return new UserResponse(
                user.getId(),
                user.getEmail(),
                user.getRole().name(),
                user.getExternalSubject(),
                user.getDisplayName());
    }

    public record UserResponse(
            Long id, String email, String role, String subject, String displayName) {}
}
