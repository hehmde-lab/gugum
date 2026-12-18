package com.gugum.familyservice.security;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.client.TestRestTemplate;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

@SpringBootTest(
        webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
        properties = {
            "server.address=127.0.0.1",
            "spring.datasource.url=jdbc:h2:mem:platform_email;DB_CLOSE_DELAY=-1;MODE=PostgreSQL",
            "app.security.public-origin=https://lab.example.test",
            "app.security.logout-url=https://lab.example.test/logout",
            "app.security.bootstrap-owner-subject=9999999999999999999999999999999999999999999999999999999999999999"
        })
@AutoConfigureMockMvc
@ActiveProfiles({"test", "platform"})
class PlatformEmailTest {
    private static final String SUBJECT = "a".repeat(64);
    private static final String OTHER = "a".repeat(63) + "b";
    private static final String EMAIL = "X-authentik-email";

    @Autowired MockMvc mvc;
    @Autowired TestRestTemplate http;
    @Autowired AppUserRepository users;

    @Test
    void memberCannotManageGlobalAccessAndErrorDispatchPreservesForbidden() {
        HttpHeaders headers = new HttpHeaders();
        headers.set("X-authentik-uid", "e".repeat(64));
        headers.set("X-authentik-groups", "gugum-users");
        var denied =
                http.exchange(
                        "/api/collections/1/eligible-users",
                        HttpMethod.GET,
                        new HttpEntity<>(headers),
                        String.class);
        assertThat(denied.getStatusCode()).isEqualTo(HttpStatus.FORBIDDEN);
        headers.setOrigin("https://lab.example.test");
        var csrfDenied =
                http.postForEntity(
                        "/api/collections",
                        new HttpEntity<>(java.util.Map.of("name", "Private"), headers),
                        String.class);
        assertThat(csrfDenied.getStatusCode()).isEqualTo(HttpStatus.FORBIDDEN);
        assertThat(http.getForEntity("/error", String.class).getStatusCode())
                .isEqualTo(HttpStatus.UNAUTHORIZED);
    }

    @Test
    void membershipWithoutEmailUsesDistinctStableLabelsAndKeepsSubjectAfterEmailAppears()
            throws Exception {
        mvc.perform(member(SUBJECT))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.subject").value(SUBJECT))
                .andExpect(jsonPath("$.role").value("MEMBER"));
        AppUser first = users.findByExternalSubject(SUBJECT).orElseThrow();
        assertThat(first.getEmail()).matches("member-[0-9a-f]{16}@gugum\\.invalid");

        mvc.perform(member(OTHER).header(EMAIL, "")).andExpect(status().isOk());
        assertThat(users.findByExternalSubject(OTHER).orElseThrow().getEmail())
                .isNotEqualTo(first.getEmail());
        mvc.perform(member(SUBJECT).header(EMAIL, "new@example.test"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.subject").value(SUBJECT))
                .andExpect(jsonPath("$.email").value(first.getEmail()));
        assertThat(users.findByExternalSubject(SUBJECT).orElseThrow().getId())
                .isEqualTo(first.getId());
    }

    @Test
    void missingEmailDoesNotReplaceAnExistingAccountLabel() throws Exception {
        String subject = "c".repeat(64);
        mvc.perform(member(subject).header(EMAIL, "existing@example.test"))
                .andExpect(status().isOk());
        mvc.perform(member(subject))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.email").value("existing@example.test"));
    }

    @Test
    void invalidIdentityOrAmbiguousEmailCannotCreateAccounts() throws Exception {
        String subject = "d".repeat(64);
        mvc.perform(member("malformed")).andExpect(status().isUnauthorized());
        mvc.perform(
                        get("/api/auth/me")
                                .header("X-authentik-uid", subject)
                                .header("X-authentik-groups", "gugum-admins"))
                .andExpect(status().isUnauthorized());
        mvc.perform(member(subject).header(EMAIL, "", "other@example.test"))
                .andExpect(status().isUnauthorized());
        mvc.perform(member(subject).header(EMAIL, "bad")).andExpect(status().isUnauthorized());
        mvc.perform(member(subject).header(EMAIL, ",other@example.test"))
                .andExpect(status().isUnauthorized());
        mvc.perform(member(subject).header(EMAIL, "member-1234567890abcdef@GUGUM.INVALID"))
                .andExpect(status().isUnauthorized());
        assertThat(users.findByExternalSubject(subject)).isEmpty();
    }

    private MockHttpServletRequestBuilder member(String subject) {
        return get("/api/auth/me")
                .header("X-authentik-uid", subject)
                .header("X-authentik-groups", "gugum-users");
    }
}
