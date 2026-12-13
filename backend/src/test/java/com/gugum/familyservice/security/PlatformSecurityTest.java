package com.gugum.familyservice.security;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;

@SpringBootTest(properties = {"spring.datasource.url=jdbc:h2:mem:platform_security;DB_CLOSE_DELAY=-1;MODE=PostgreSQL", "app.security.public-origin=https://lab.example.test", "app.security.logout-url=https://lab.example.test/logout", "app.security.bootstrap-owner-subject=9999999999999999999999999999999999999999999999999999999999999999"})
@AutoConfigureMockMvc
@ActiveProfiles({"test", "platform"})
class PlatformSecurityTest {
    private static final String OWNER = "a".repeat(64), MEMBER = "b".repeat(64), OTHER = "c".repeat(64);
    @Autowired MockMvc mvc;
    @Autowired com.fasterxml.jackson.databind.ObjectMapper json;

    @Test
    void identityRequiresUnambiguousTrustedUidAndMembership() throws Exception {
        mvc.perform(get("/api/auth/me")).andExpect(status().isUnauthorized());
        mvc.perform(get("/api/auth/me").header("X-authentik-uid", OWNER, MEMBER)
                .header("X-authentik-email", "owner@example.test").header("X-authentik-groups", "gugum-users"))
                .andExpect(status().isUnauthorized());
        mvc.perform(get("/api/auth/me").header("X-authentik-uid", OWNER)
                .header("X-authentik-email", "owner@example.test").header("X-authentik-groups", "other"))
                .andExpect(status().isUnauthorized());
        mvc.perform(get("/api/auth/me").header("X-authentik-uid", OWNER)
                .header("X-authentik-email", "owner@example.test").header("X-authentik-groups", "gugum-users|gugum-admins"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.role").value("OWNER"));
        mvc.perform(get("/api/auth/me").header("X-authentik-uid", OWNER)
                .header("X-authentik-email", "owner@example.test").header("X-authentik-groups", "gugum-users"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.role").value("MEMBER"));
        mvc.perform(get("/api/auth/me").header("X-authentik-uid", "9".repeat(64))
                .header("X-authentik-email", "bootstrap@example.test").header("X-authentik-groups", "gugum-users"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.role").value("OWNER"));
        mvc.perform(get("/api/auth/me").header("X-authentik-uid", "9".repeat(64))
                .header("X-authentik-email", "bootstrap@example.test").header("X-authentik-groups", "gugum-users"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.role").value("OWNER"));
        mvc.perform(get("/api/auth/me").header("X-authentik-uid", "9".repeat(64))
                .header("X-authentik-email", "bootstrap@example.test").header("X-authentik-groups", "other"))
                .andExpect(status().isUnauthorized());
        mvc.perform(get("/api/auth/me").header("X-authentik-uid", OTHER)
                .header("X-authentik-email", "owner@example.test").header("X-authentik-groups", "gugum-users"))
                .andExpect(status().isForbidden());
    }

    @Test
    void missingOrMalformedBootstrapOwnerFailsClosed() {
        var config = new PlatformSecurityConfiguration();
        org.junit.jupiter.api.Assertions.assertThrows(IllegalStateException.class,
                () -> config.platformSecurity(null, null, "https://lab.example.test", "https://lab.example.test/logout", ""));
        org.junit.jupiter.api.Assertions.assertThrows(IllegalStateException.class,
                () -> config.platformSecurity(null, null, "https://lab.example.test", "https://lab.example.test/logout", "ABC"));
    }

    @Test
    void firstLoginCreatesShadowAndUserCreationIsNotExposed() throws Exception {
        mvc.perform(get("/api/auth/me").header("X-authentik-uid", MEMBER)
                .header("X-authentik-email", "member@example.test").header("X-authentik-groups", "gugum-users"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.role").value("MEMBER"));
        mvc.perform(get("/api/users").header("X-authentik-uid", MEMBER)
                .header("X-authentik-email", "member@example.test").header("X-authentik-groups", "gugum-users"))
                .andExpect(status().isOk()).andExpect(jsonPath("$[?(@.subject == '" + MEMBER + "')]").exists());
        mvc.perform(post("/api/users").header("X-authentik-uid", MEMBER)
                .header("X-authentik-email", "member@example.test").header("X-authentik-groups", "gugum-users")
                .header("Origin", "https://lab.example.test").contentType(MediaType.APPLICATION_JSON).content("{}"))
                .andExpect(status().isForbidden());
    }

    @Test
    void onlyCollectionManagerCanShareWithPreviouslyAuthenticatedUsers() throws Exception {
        String owner = "d".repeat(64), target = "e".repeat(64), stranger = "f".repeat(64);
        var csrf = mvc.perform(get("/api/auth/csrf").header("X-authentik-uid", owner)
                .header("X-authentik-email", "lookup-owner@example.test").header("X-authentik-groups", "gugum-users"))
                .andExpect(status().isOk()).andReturn().getResponse().getCookie("XSRF-TOKEN");
        var created = mvc.perform(post("/api/collections").header("X-authentik-uid", owner)
                .header("X-authentik-email", "lookup-owner@example.test").header("X-authentik-groups", "gugum-users")
                .header("Origin", "https://lab.example.test").cookie(csrf).header("X-XSRF-TOKEN", csrf.getValue())
                .contentType(MediaType.APPLICATION_JSON).content("{\"name\":\"Private\"}"))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString();
        long id = json.readTree(created).get("id").asLong();
        mvc.perform(get("/api/auth/me").header("X-authentik-uid", target)
                .header("X-authentik-email", "target@example.test").header("X-authentik-groups", "gugum-users"))
                .andExpect(status().isOk());
        mvc.perform(get("/api/collections/" + id + "/eligible-users").header("X-authentik-uid", stranger)
                .header("X-authentik-email", "stranger@example.test").header("X-authentik-groups", "gugum-users"))
                .andExpect(status().isForbidden());
        mvc.perform(get("/api/collections/" + id + "/eligible-users").header("X-authentik-uid", owner)
                .header("X-authentik-email", "lookup-owner@example.test").header("X-authentik-groups", "gugum-users"))
                .andExpect(status().isOk()).andExpect(jsonPath("$[?(@.subject == '" + target + "')]").exists());
        mvc.perform(post("/api/collections/" + id + "/access/users").header("X-authentik-uid", owner)
                .header("X-authentik-email", "lookup-owner@example.test").header("X-authentik-groups", "gugum-users")
                .header("Origin", "https://lab.example.test").cookie(csrf).header("X-XSRF-TOKEN", csrf.getValue())
                .contentType(MediaType.APPLICATION_JSON).content("{\"subject\":\"" + target + "\",\"permission\":\"VIEW\"}"))
                .andExpect(status().isCreated()).andExpect(jsonPath("$.userSubject").value(target));
        mvc.perform(get("/api/collections/" + id).header("X-authentik-uid", target)
                .header("X-authentik-email", "target@example.test").header("X-authentik-groups", "gugum-users"))
                .andExpect(status().isOk());
    }
}
