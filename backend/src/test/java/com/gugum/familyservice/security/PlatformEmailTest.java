package com.gugum.familyservice.security;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.client.TestRestTemplate;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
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

    @LocalServerPort int port;
    @Autowired MockMvc mvc;
    @Autowired ObjectMapper json;

    @Test
    void disabledMobileRejectsGatewayMarkerInsteadOfUsingBrowserIdentity() throws Exception {
        String subject = "16".repeat(32);
        String marker = "X-Platform-Mobile: gugum-mobile\r\n";
        for (String path : List.of("/api/auth/me", "/api/me/sync")) {
            assertThat(gatewayRequest(subject, "GET " + path, marker, ""))
                    .as(path)
                    .startsWith("HTTP/1.1 401");
        }
        assertThat(users.findByExternalSubject(subject)).isEmpty();
    }

    @Test
    void tomcatAcceptsUtf8GatewayProfileWithoutLooseningIdentityChecks() throws Exception {
        String subject = "3".repeat(64);
        for (String path : List.of("/api/auth/me", "/api/collections/1/memories/previews")) {
            assertThat(gatewayRequest(subject, "GET " + path, "", ""))
                    .as(path)
                    .startsWith("HTTP/1.1 200");
        }
        assertThat(users.findByExternalSubject(subject).orElseThrow().getDisplayName())
                .isEqualTo("Марія Коваль");
    }

    @Test
    void tomcatPreservesCsrfDenialWithUtf8GatewayProfile() throws Exception {
        String headers = "Origin: https://lab.example.test\r\nContent-Type: application/json\r\n";
        String body = "{\"name\":\"Private\"}";
        assertThat(gatewayRequest("7".repeat(64), "POST /api/collections", headers, body))
                .startsWith("HTTP/1.1 403");
    }

    private String gatewayRequest(String subject, String target, String headers, String body)
            throws Exception {
        String request =
                target
                        + " HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n"
                        + "X-authentik-uid: "
                        + subject
                        + "\r\nX-authentik-groups: gugum-users\r\n"
                        + "X-authentik-name: Марія Коваль\r\n"
                        + headers
                        + "Content-Length: "
                        + body.getBytes(StandardCharsets.UTF_8).length
                        + "\r\n\r\n"
                        + body;
        try (Socket socket = new Socket("127.0.0.1", port)) {
            socket.setSoTimeout(10000);
            socket.getOutputStream().write(request.getBytes(StandardCharsets.UTF_8));
            return new String(socket.getInputStream().readAllBytes(), StandardCharsets.UTF_8);
        }
    }

    @Autowired TestRestTemplate http;
    @Autowired AppUserRepository users;

    @Test
    void utf8ProfileAllowsCreationAndDoesNotGrantAnotherSubjectAccess() throws Exception {
        String subject = "4".repeat(64);
        var created =
                mvc.perform(createCollection(subject))
                        .andExpect(status().isCreated())
                        .andReturn()
                        .getResponse();
        long id = json.readTree(created.getContentAsByteArray()).get("id").asLong();
        mvc.perform(
                        get("/api/collections/{id}/memories/previews", id)
                                .headers(profileHeaders("5".repeat(64))))
                .andExpect(status().isForbidden());
    }

    @Test
    void firewallStillRejectsControlBytesInOtherHeaders() throws Exception {
        mvc.perform(createCollection("6".repeat(64)).header("X-Other", "a\u0090b"))
                .andExpect(status().isBadRequest());
    }

    private MockHttpServletRequestBuilder createCollection(String subject) throws Exception {
        HttpHeaders headers = profileHeaders(subject);
        var csrf =
                mvc.perform(get("/api/auth/csrf").headers(headers))
                        .andExpect(status().isOk())
                        .andReturn()
                        .getResponse()
                        .getCookie("XSRF-TOKEN");
        return post("/api/collections")
                .headers(headers)
                .header("Origin", "https://lab.example.test")
                .cookie(csrf)
                .header("X-XSRF-TOKEN", csrf.getValue())
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"name\":\"Private\"}");
    }

    private HttpHeaders profileHeaders(String subject) {
        HttpHeaders headers = new HttpHeaders();
        headers.set("X-authentik-uid", subject);
        headers.set("X-authentik-groups", "gugum-users");
        headers.set(
                "X-Authentik-Name",
                new String("Марія".getBytes(StandardCharsets.UTF_8), StandardCharsets.ISO_8859_1));
        return headers;
    }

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

    @Test
    void gatewayProfileFollowsUidAndKeepsTheOriginalAccountLabel() throws Exception {
        String subject = "1".repeat(64);
        String label = "profile@example.test";
        String name = "Софія Коваль";
        String bytes =
                new String(name.getBytes(StandardCharsets.UTF_8), StandardCharsets.ISO_8859_1);
        mvc.perform(member(subject).header(EMAIL, label).header("X-authentik-name", bytes))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.displayName").value(name))
                .andExpect(jsonPath("$.role").value("MEMBER"));
        AppUser before = users.findByExternalSubject(subject).orElseThrow();
        assertThat(before.getDisplayName()).isEqualTo(name);
        mvc.perform(
                        member(subject)
                                .header(EMAIL, "different@example.test")
                                .header("X-authentik-name", "  Софія  ")
                                .header("X-authentik-username", "untrusted"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.subject").value(subject))
                .andExpect(jsonPath("$.email").value(label))
                .andExpect(jsonPath("$.displayName").value("Софія"));
        AppUser after = users.findByExternalSubject(subject).orElseThrow();
        assertThat(after.getId()).isEqualTo(before.getId());
        assertThat(after.getDisplayName()).isEqualTo("Софія");
        String account = "$[?(@.subject == '" + subject + "')]";
        mvc.perform(
                        get("/api/users")
                                .header("X-authentik-uid", subject)
                                .header("X-authentik-groups", "gugum-users"))
                .andExpect(status().isOk())
                .andExpect(
                        jsonPath(account + ".displayName")
                                .value(org.hamcrest.Matchers.contains("Софія")));
        mvc.perform(
                        get("/api/collections/1/eligible-users")
                                .header("X-authentik-uid", "9".repeat(64))
                                .header("X-authentik-groups", "gugum-users"))
                .andExpect(status().isOk())
                .andExpect(
                        jsonPath(account + ".name").value(org.hamcrest.Matchers.contains("Софія")));
    }

    @Test
    void ambiguousOrInvalidMetadataCannotSupplyANameOrGrantAccess() throws Exception {
        String subject = "2".repeat(64);
        mvc.perform(
                        get("/api/auth/me")
                                .header("X-authentik-name", "Owner")
                                .header("X-authentik-uid", subject)
                                .header("X-authentik-groups", "other"))
                .andExpect(status().isUnauthorized());
        assertThat(users.findByExternalSubject(subject)).isEmpty();
        mvc.perform(member(subject).header("X-authentik-username", "forged"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.displayName").doesNotExist());
        mvc.perform(member(subject).header("X-authentik-name", "A", "B"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.displayName").doesNotExist());
        for (String invalid :
                List.of("A, B", "A@B", "  ", "A\nB", "A\u202eB", "x".repeat(256), "A\u00c3")) {
            mvc.perform(member(subject).header("X-authentik-name", invalid))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.displayName").doesNotExist());
        }
        mvc.perform(member(subject).header("X-authentik-name", "Owner"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.role").value("MEMBER"));
        mvc.perform(
                        member(subject)
                                .header("X-authentik-name", "New")
                                .header("X-Gugum-Upload-Subject", OTHER))
                .andExpect(status().isForbidden());
        assertThat(users.findByExternalSubject(subject).orElseThrow().getDisplayName())
                .isEqualTo("Owner");
    }

    private MockHttpServletRequestBuilder member(String subject) {
        return get("/api/auth/me")
                .header("X-authentik-uid", subject)
                .header("X-authentik-groups", "gugum-users");
    }
}
