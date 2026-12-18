package com.gugum.familyservice.security;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.Map;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.client.TestRestTemplate;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.test.context.ActiveProfiles;

@SpringBootTest(
        webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
        properties = {
            "server.address=127.0.0.1",
            "spring.datasource.url=jdbc:h2:mem:local_http;DB_CLOSE_DELAY=-1;MODE=PostgreSQL"
        })
@ActiveProfiles("test")
class LocalHttpSecurityTest {
    @Autowired TestRestTemplate http;
    @Autowired AppUserRepository users;
    @Autowired JwtTokenService tokens;
    private final HttpHeaders headers = new HttpHeaders();

    @BeforeEach
    void signIn() {
        AppUser user =
                users.findByEmailIgnoreCase("member@example.test")
                        .orElseGet(
                                () ->
                                        users.save(
                                                new AppUser(
                                                        "member@example.test",
                                                        "!",
                                                        UserRole.MEMBER)));
        headers.setBearerAuth(tokens.createToken(new AppUserPrincipal(user)));
    }

    @Test
    void memberDeniedUserCreationGetsForbiddenAndCannotAccessErrorEndpointAnonymously() {
        var denied =
                http.postForEntity(
                        "/api/users",
                        new HttpEntity<>(Map.of("email", "new@example.test"), headers),
                        String.class);
        assertThat(denied.getStatusCode()).isEqualTo(HttpStatus.FORBIDDEN);
        assertThat(denied.getHeaders().containsKey(JwtAuthenticationFilter.INVALID_TOKEN_HEADER))
                .isFalse();
        assertThat(users.findByEmailIgnoreCase("new@example.test")).isEmpty();
        assertThat(http.getForEntity("/error", String.class).getStatusCode())
                .isEqualTo(HttpStatus.UNAUTHORIZED);
    }

    @Test
    void invalidCollectionBodyIsBadRequest() {
        var invalid =
                http.postForEntity(
                        "/api/collections", new HttpEntity<>(Map.of(), headers), String.class);
        assertThat(invalid.getStatusCode()).isEqualTo(HttpStatus.BAD_REQUEST);
    }

    @Test
    void localGrantCannotUsePlatformSubject() {
        var created =
                http.postForEntity(
                        "/api/collections",
                        new HttpEntity<>(Map.of("name", "Family"), headers),
                        com.fasterxml.jackson.databind.JsonNode.class);
        assertThat(created.getStatusCode()).isEqualTo(HttpStatus.CREATED);
        var invalid =
                http.postForEntity(
                        "/api/collections/{id}/access/users",
                        new HttpEntity<>(
                                Map.of("subject", "a".repeat(64), "permission", "VIEW"), headers),
                        String.class,
                        created.getBody().get("id").asLong());
        assertThat(invalid.getStatusCode()).isEqualTo(HttpStatus.BAD_REQUEST);
    }
}
