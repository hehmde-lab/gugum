package com.gugum.familyservice.security;

import jakarta.validation.Valid;
import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@org.springframework.context.annotation.Profile("!platform")
@RestController
@RequestMapping("/api/users")
public class UserAccountController {
    private final UserAccountService accounts;

    public UserAccountController(UserAccountService accounts) {
        this.accounts = accounts;
    }

    @GetMapping
    public java.util.List<UserResponse> listUsers() {
        return accounts.listUsers().stream()
                .map(user -> new UserResponse(user.getId(), user.getEmail(), user.getRole().name()))
                .toList();
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public CreatedMemberResponse createMember(@Valid @RequestBody CreateMemberRequest request) {
        UserAccountService.CreatedMember createdMember = accounts.createMember(request.email());
        AppUser user = createdMember.user();
        return new CreatedMemberResponse(user.getId(), user.getEmail(), user.getRole().name(), createdMember.temporaryPassword());
    }

    public static record CreateMemberRequest(@Email @NotBlank @Size(max = 320) String email) { }
    public static record UserResponse(Long id, String email, String role) { }
    public static record CreatedMemberResponse(Long id, String email, String role, String temporaryPassword) { }
}
