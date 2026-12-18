package com.gugum.familyservice.collection;

import com.gugum.familyservice.security.UserRole;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/collections")
public class CollectionController {
    private final CollectionService collections;

    public CollectionController(CollectionService collections) {
        this.collections = collections;
    }

    @GetMapping
    public List<CollectionService.CollectionResponse> list(Authentication authentication) {
        return collections.list(RequestActor.from(authentication));
    }

    @GetMapping("/{collectionId}")
    public CollectionService.CollectionResponse get(
            @PathVariable Long collectionId, Authentication authentication) {
        return collections.get(collectionId, RequestActor.from(authentication));
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public CollectionService.CollectionResponse create(
            @Valid @RequestBody CreateCollectionRequest request, Authentication authentication) {
        return collections.create(
                request.name(), request.description(), RequestActor.from(authentication));
    }

    @PostMapping("/{collectionId}/access/users")
    @ResponseStatus(HttpStatus.CREATED)
    public CollectionService.CollectionAccessResponse grantUser(
            @PathVariable Long collectionId,
            @Valid @RequestBody UserAccessRequest request,
            Authentication authentication) {
        RequestActor actor = RequestActor.from(authentication);
        if (!request.matchesIdentityMode(actor)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        }
        return actor.subject() == null
                ? collections.grantUser(collectionId, request.email(), request.permission(), actor)
                : collections.grantSubject(
                        collectionId, request.subject(), request.permission(), actor);
    }

    @GetMapping("/{collectionId}/eligible-users")
    public List<PlatformDirectory.Entry> eligibleUsers(
            @PathVariable Long collectionId, Authentication authentication) {
        return collections.eligibleUsers(collectionId, RequestActor.from(authentication));
    }

    @PostMapping("/{collectionId}/access/roles")
    @ResponseStatus(HttpStatus.CREATED)
    public CollectionService.CollectionAccessResponse grantRole(
            @PathVariable Long collectionId,
            @Valid @RequestBody RoleAccessRequest request,
            Authentication authentication) {
        return collections.grantRole(
                collectionId,
                request.role(),
                request.permission(),
                RequestActor.from(authentication));
    }

    @DeleteMapping("/{collectionId}/access/{grantId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void revokeAccess(
            @PathVariable Long collectionId,
            @PathVariable Long grantId,
            Authentication authentication) {
        collections.revoke(collectionId, grantId, RequestActor.from(authentication));
    }

    record CreateCollectionRequest(
            @NotBlank @Size(max = 255) String name, @Size(max = 1000) String description) {}

    record UserAccessRequest(
            @Email String email, String subject, @NotNull CollectionPermission permission) {
        boolean matchesIdentityMode(RequestActor actor) {
            return actor.subject() == null
                    ? email != null && !email.isBlank() && subject == null
                    : email == null && subject != null && subject.matches("[a-f0-9]{64}");
        }
    }

    record RoleAccessRequest(@NotNull UserRole role, @NotNull CollectionPermission permission) {}
}
