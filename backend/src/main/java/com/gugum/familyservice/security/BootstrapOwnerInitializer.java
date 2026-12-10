package com.gugum.familyservice.security;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.ApplicationRunner;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

@org.springframework.context.annotation.Profile("!platform")
@Configuration
public class BootstrapOwnerInitializer {
    @Bean
    ApplicationRunner bootstrapOwner(UserAccountService accounts,
            @Value("${app.bootstrap.owner-email:}") String email,
            @Value("${app.bootstrap.owner-password:}") String password) {
        return arguments -> {
            if (email.isBlank() && password.isBlank()) {
                return;
            }
            if (email.isBlank() || password.isBlank() || password.length() < 12) {
                throw new IllegalStateException("Set both bootstrap owner email and a password of at least 12 characters");
            }
            accounts.createOwnerIfMissing(email, password);
        };
    }
}
