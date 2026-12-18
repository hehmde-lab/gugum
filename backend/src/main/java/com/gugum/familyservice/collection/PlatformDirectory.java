package com.gugum.familyservice.collection;

import com.gugum.familyservice.security.AppUserRepository;
import java.util.List;
import org.springframework.context.annotation.Profile;
import org.springframework.stereotype.Service;

/** Previously authenticated platform accounts; not a live identity-provider directory. */
@Service
@Profile("platform")
public class PlatformDirectory {
    private final AppUserRepository users;

    public PlatformDirectory(AppUserRepository users) {
        this.users = users;
    }

    public List<Entry> eligibleUsers() {
        return users.findAllByOrderByEmailAsc().stream()
                .filter(user -> user.isEnabled() && user.getExternalSubject() != null)
                .map(
                        user ->
                                new Entry(
                                        user.getExternalSubject(),
                                        user.getEmail(),
                                        user.getDisplayName()))
                .toList();
    }

    public record Entry(String subject, String email, String name) {}
}
