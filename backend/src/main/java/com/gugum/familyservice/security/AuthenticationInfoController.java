package com.gugum.familyservice.security;

import java.util.Map;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.env.Environment;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.web.csrf.CsrfToken;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/auth")
public class AuthenticationInfoController {
    private final Environment environment;
    private final String logoutUrl;

    public AuthenticationInfoController(
            Environment environment, @Value("${app.security.logout-url:}") String logoutUrl) {
        this.environment = environment;
        this.logoutUrl = logoutUrl;
    }

    @GetMapping("/mode")
    public Map<String, String> mode() {
        return environment.matchesProfiles("platform")
                ? Map.of("mode", "platform", "logoutUrl", logoutUrl)
                : Map.of("mode", "local");
    }

    @GetMapping("/me")
    public Map<String, String> me(@AuthenticationPrincipal AppUserPrincipal user) {
        if (environment.matchesProfiles("platform")) {
            return Map.of(
                    "email",
                    user.getUsername(),
                    "role",
                    user.getRole().name(),
                    "subject",
                    user.user().getExternalSubject());
        }
        return Map.of("email", user.getUsername(), "role", user.getRole().name());
    }

    @GetMapping("/csrf")
    public Map<String, String> csrf(CsrfToken token) {
        return Map.of("token", token.getToken());
    }
}
