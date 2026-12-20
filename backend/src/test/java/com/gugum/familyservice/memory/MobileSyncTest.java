package com.gugum.familyservice.memory;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.doAnswer;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.gugum.familyservice.media.MediaStorage;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.Executors;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

@SpringBootTest(
        properties = {
            "spring.datasource.url=jdbc:h2:mem:mobile;DB_CLOSE_DELAY=-1;MODE=PostgreSQL",
            "app.security.public-origin=https://lab.example.test",
            "app.security.logout-url=https://lab.example.test/logout",
            "app.security.bootstrap-owner-subject=9999999999999999999999999999999999999999999999999999999999999999",
            "PLATFORM_MOBILE_CLIENT_ID=gugum-mobile"
        })
@ActiveProfiles({"test", "platform"})
@AutoConfigureMockMvc
class MobileSyncTest {
    static final String BASE = "/api/me/sync";
    static final String OWNER = "a".repeat(64);
    static final String ADMIN = "9".repeat(64);
    @Autowired MockMvc mvc;
    @Autowired ObjectMapper json;
    @Autowired JdbcTemplate db;
    @MockitoBean MediaStorage storage;
    @MockitoBean MediaPreviewService previews;

    private MockHttpServletRequestBuilder web(MockHttpServletRequestBuilder req, String uid) {
        return req.header("X-authentik-uid", uid).header("X-authentik-groups", "gugum-users");
    }

    private MockHttpServletRequestBuilder mobile(MockHttpServletRequestBuilder req, String uid) {
        return web(req, uid).header("X-Platform-Mobile", "gugum-mobile");
    }

    private JsonNode call(MockHttpServletRequestBuilder req, int code) throws Exception {
        var result =
                mvc.perform(mobile(req, OWNER))
                        .andExpect(status().is(code))
                        .andReturn()
                        .getResponse();
        return json.readTree(result.getContentAsByteArray());
    }

    private MockHttpServletRequestBuilder body(MockHttpServletRequestBuilder req, Object object)
            throws Exception {
        return req.contentType("application/json").content(json.writeValueAsBytes(object));
    }

    @Test
    void requiresGatewayDecisionAndNoBrowserCredentials() throws Exception {
        mvc.perform(web(get(BASE), OWNER)).andExpect(status().isUnauthorized());
        mvc.perform(web(get(BASE), OWNER).header("X-Platform-Mobile", "other-mobile"))
                .andExpect(status().isUnauthorized());
        mvc.perform(mobile(get(BASE), OWNER).header("Cookie", "x=y"))
                .andExpect(status().isUnauthorized());
        mvc.perform(mobile(get(BASE), OWNER).header("Authorization", "Bearer untrusted"))
                .andExpect(status().isUnauthorized());
        mvc.perform(
                        get(BASE)
                                .header("X-Platform-Mobile", "gugum-mobile")
                                .header("X-authentik-uid", OWNER)
                                .header("X-authentik-groups", "not-gugum-users"))
                .andExpect(status().isUnauthorized());
        mvc.perform(mobile(get(BASE), OWNER).header("Origin", "https://lab.example.test"))
                .andExpect(status().isUnauthorized());
        mvc.perform(mobile(get(BASE), OWNER).header("X-authentik-uid", OWNER))
                .andExpect(status().isUnauthorized());
        mvc.perform(mobile(get(BASE), OWNER).header("X-Gugum-Upload-Subject", ADMIN))
                .andExpect(status().isForbidden());
    }

    @Test
    void malformedCredentialsAndDisallowedRoutesCannotProvisionAnAccount() throws Exception {
        String uid = "c".repeat(64);
        String me = "/api/auth/me";
        for (var marker : List.of("", "other-mobile", "gugum-mobile,gugum-mobile")) {
            mvc.perform(web(get(me), uid).header("X-Platform-Mobile", marker))
                    .andExpect(status().isUnauthorized());
        }
        mvc.perform(mobile(get(me), uid).header("X-Platform-Mobile", "gugum-mobile"))
                .andExpect(status().isUnauthorized());
        mvc.perform(web(get(me), uid).header("Authorization", "Bearer untrusted"))
                .andExpect(status().isUnauthorized());
        mvc.perform(mobile(get("/api/auth/csrf"), uid)).andExpect(status().isUnauthorized());
        mvc.perform(mobile(post("/api/users"), uid)).andExpect(status().isUnauthorized());
        mvc.perform(mobile(get("/mobile/v1/auth/me"), uid)).andExpect(status().isUnauthorized());
        assertThat(
                        db.queryForObject(
                                "select count(*) from app_users where external_subject=?",
                                Integer.class,
                                uid))
                .isZero();
    }

    @Test
    void bothClientsSeeTheSameAccountAndCurrentRole() throws Exception {
        String me = "/api/auth/me";
        var browser =
                mvc.perform(web(get(me), OWNER))
                        .andExpect(status().isOk())
                        .andReturn()
                        .getResponse();
        assertThat(call(get(me), 200)).isEqualTo(json.readTree(browser.getContentAsByteArray()));
        mvc.perform(mobile(get(me), ADMIN)).andExpect(jsonPath("$.role").value("OWNER"));
        mvc.perform(
                        get(me).header("X-Platform-Mobile", "gugum-mobile")
                                .header("X-authentik-uid", OWNER)
                                .header("X-authentik-groups", "gugum-users|gugum-admins"))
                .andExpect(jsonPath("$.role").value("OWNER"));
        assertThat(call(get(me), 200).path("role").asText()).isEqualTo("MEMBER");
        mvc.perform(web(get("/mobile/v1/auth/me"), OWNER)).andExpect(status().isNotFound());
    }

    @Test
    void browserOwnerCannotUseSyncEvenWithValidCsrf() throws Exception {
        var csrf =
                mvc.perform(web(get("/api/auth/csrf"), ADMIN))
                        .andExpect(status().isOk())
                        .andReturn()
                        .getResponse()
                        .getCookie("XSRF-TOKEN");
        var device = UUID.randomUUID();
        var id = UUID.randomUUID();
        String assignment = BASE + "/assignments/" + id;
        for (var req :
                List.of(
                        get(BASE),
                        body(post(BASE + "/installations"), Map.of("id", device, "label", "Phone")),
                        post(BASE + "/assignments"),
                        patch(assignment),
                        delete(assignment),
                        delete(BASE + "/installations/" + device),
                        post(assignment + "/uploads"),
                        put(assignment + "/uploads/" + UUID.randomUUID()))) {
            mvc.perform(
                            web(req, ADMIN)
                                    .header("Origin", "https://lab.example.test")
                                    .cookie(csrf)
                                    .header("X-XSRF-TOKEN", csrf.getValue()))
                    .andExpect(status().isUnauthorized());
        }
        assertThat(
                        db.queryForObject(
                                "select count(*) from sync_installations where id=?",
                                Integer.class,
                                device))
                .isZero();
        var create = Map.of("name", "Private");
        mvc.perform(
                        web(body(post("/api/collections"), create), ADMIN)
                                .header("Origin", "https://lab.example.test"))
                .andExpect(status().isForbidden());
        mvc.perform(
                        web(body(post("/api/collections"), create), ADMIN)
                                .header("Origin", "https://lab.example.test")
                                .cookie(csrf)
                                .header("X-XSRF-TOKEN", csrf.getValue()))
                .andExpect(status().isCreated());
    }

    @Test
    void authenticatedVisitsRepairAnExistingAccountWithoutTouchingOrdinaryCollections()
            throws Exception {
        String subject = "b".repeat(64);
        String email = "legacy@example.invalid";
        db.update(
                "insert into app_users(email,password_hash,role,enabled,external_subject) values(?, '!', 'MEMBER', true, ?)",
                email,
                subject);
        db.update(
                "insert into memory_collections(name,created_by_email,created_by_subject,is_global) values('З телефона',?,?,false)",
                email,
                subject);
        try (var workers = Executors.newFixedThreadPool(2)) {
            var first =
                    workers.submit(
                            () ->
                                    mvc.perform(web(get("/api/collections"), subject))
                                            .andExpect(status().isOk()));
            var second =
                    workers.submit(
                            () ->
                                    mvc.perform(mobile(get(BASE), subject))
                                            .andExpect(status().isOk()));
            first.get();
            second.get();
        }
        assertThat(
                        db.queryForObject(
                                "select count(*) from memory_collections where created_by_subject=? and phone_owner_id is null",
                                Integer.class,
                                subject))
                .isOne();
        assertThat(
                        db.queryForObject(
                                "select count(*) from memory_collections c join app_users u on c.phone_owner_id=u.id join albums a on a.collection_id=c.id where u.external_subject=? and a.is_no_album",
                                Integer.class,
                                subject))
                .isOne();
    }

    @Test
    void concurrentProvisioningIsPrivateEvenFromAdministrators() throws Exception {
        try (var workers = Executors.newFixedThreadPool(2)) {
            var first = workers.submit(() -> call(get(BASE), 200));
            var second = workers.submit(() -> call(get(BASE), 200));
            assertThat(first.get().get("collectionId")).isEqualTo(second.get().get("collectionId"));
        }
        long id = call(get(BASE), 200).path("collectionId").asLong();
        String collection = "/api/collections/" + id;
        mvc.perform(web(get("/api/collections/" + id), OWNER))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.phone").value(true))
                .andExpect(jsonPath("$.canManage").value(false));
        mvc.perform(mobile(get(collection), ADMIN)).andExpect(status().isForbidden());
        mvc.perform(mobile(get(collection + "/people"), ADMIN)).andExpect(status().isForbidden());
        mvc.perform(mobile(get(collection + "/albums"), ADMIN)).andExpect(status().isForbidden());
        call(body(post(collection + "/albums"), Map.of("name", "Forbidden")), 403);
        call(
                body(
                        post(collection + "/access/roles"),
                        Map.of("role", "OWNER", "permission", "VIEW")),
                403);
        assertThat(
                        db.queryForObject(
                                "select count(*) from collection_access_grants where collection_id=?",
                                Integer.class,
                                id))
                .isZero();
        assertThat(
                        db.queryForObject(
                                "select count(*) from albums where collection_id=? and is_no_album",
                                Integer.class,
                                id))
                .isOne();
    }

    @Test
    void assignmentAndDurableReceiptsSurviveLostResponsesAndRespectTrash() throws Exception {
        doAnswer(
                        call -> {
                            call.getArgument(1, InputStream.class)
                                    .transferTo(OutputStream.nullOutputStream());
                            return null;
                        })
                .when(storage)
                .put(any(), any(), anyLong(), any());
        UUID device = UUID.randomUUID();
        call(body(post(BASE + "/installations"), Map.of("id", device, "label", "Phone")), 200);
        var mapping =
                Map.of(
                        "installationId",
                        device,
                        "sourceId",
                        UUID.randomUUID(),
                        "label",
                        "Camera",
                        "newAlbumName",
                        "Trip");
        String assignments = BASE + "/assignments";
        mvc.perform(mobile(body(post(assignments), mapping), ADMIN))
                .andExpect(status().isNotFound());
        call(
                body(
                        post(assignments),
                        Map.of(
                                "installationId",
                                device,
                                "sourceId",
                                UUID.randomUUID(),
                                "label",
                                "Camera",
                                "albumId",
                                0)),
                404);
        var result = call(body(post(assignments), mapping), 200);
        assertThat(call(body(post(assignments), mapping), 200)).isEqualTo(result);
        String assignment = assignments + "/" + result.get("id").asText();
        String collection =
                "/api/collections/" + call(get(BASE), 200).path("collectionId").asLong();
        String album = collection + "/albums/" + result.get("albumId").asLong();
        call(delete(album), 409);
        String uploads = assignment + "/uploads";
        UUID one = start(uploads, "one.jpg");
        UUID two = start(uploads, "two.jpg");
        long id;
        try (var workers = Executors.newFixedThreadPool(2)) {
            var a = workers.submit(() -> send(uploads, one, 1));
            var b = workers.submit(() -> send(uploads, two, 1));
            id = a.get().get("memoryId").asLong();
            assertThat(b.get().get("memoryId").asLong()).isEqualTo(id);
        }
        assertThat(send(uploads, one, 1).get("memoryId").asLong()).isEqualTo(id);
        assertThat(send(uploads, start(uploads, "one.jpg"), 2).get("memoryId").asLong())
                .isNotEqualTo(id);
        call(delete(collection + "/memories/" + id), 204);
        assertThat(send(uploads, one, 1).get("status").asText()).isEqualTo("SUPPRESSED");
        assertThat(send(uploads, start(uploads, "new.jpg"), 1).get("status").asText())
                .isEqualTo("SUPPRESSED");
        var pending = start(uploads, "pending.jpg");
        call(body(patch(assignment), Map.of("enabled", false, "revision", 1)), 200);
        call(put(uploads + "/" + pending).content(new byte[] {3}), 409);
        call(delete(album), 409);
        call(delete(assignment + "?revision=1"), 409);
        call(delete(assignment + "?revision=2"), 204);
        call(delete(album), 204);
        call(put(uploads + "/" + pending).content(new byte[] {3}), 404);
    }

    private UUID start(String uploads, String name) throws Exception {
        UUID id = UUID.randomUUID();
        var metadata =
                Map.of(
                        "revision",
                        1,
                        "requestId",
                        id,
                        "fileName",
                        name,
                        "contentType",
                        "image/jpeg",
                        "sizeBytes",
                        1);
        assertThat(call(body(post(uploads), metadata), 200).get("status").asText())
                .isEqualTo("PENDING");
        return id;
    }

    private JsonNode send(String uploads, UUID id, int value) throws Exception {
        return call(put(uploads + "/" + id).content(new byte[] {(byte) value}), 200);
    }
}
