package com.gugum.familyservice.memory;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.verifyNoInteractions;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.gugum.familyservice.media.MediaStorage;
import java.io.ByteArrayInputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpRequest.BodyPublishers;
import java.net.http.HttpResponse;
import java.net.http.HttpResponse.BodyHandlers;
import java.time.Duration;
import java.util.List;
import java.util.concurrent.Executors;
import java.util.zip.ZipInputStream;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.bean.override.mockito.MockitoBean;

@SpringBootTest(
        webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
        properties = {
            "server.address=127.0.0.1",
            "spring.datasource.url=jdbc:h2:mem:platform_batch;DB_CLOSE_DELAY=-1;MODE=PostgreSQL",
            "app.security.public-origin=https://lab.example.test",
            "app.security.logout-url=https://lab.example.test/logout",
            "PLATFORM_MOBILE_CLIENT_ID=gugum-mobile",
            "app.security.bootstrap-owner-subject=9999999999999999999999999999999999999999999999999999999999999999"
        })
@ActiveProfiles({"test", "platform"})
class PlatformBatchHttpTest {
    private static final String ORIGIN = "https://lab.example.test";
    private static final String BASE = "/api/collections/1/memories/";
    private static final String EXPECTED_SUBJECT = "X-Gugum-Upload-Subject";
    private static final String SUBJECT = "a".repeat(64);
    private static final byte[] PHOTO = new byte[16_384];
    private static final String METADATA =
            """
            {"albumId":0,"title":"Upload","filename":"photo.jpg","contentType":"image/jpeg","sizeBytes":%d}
            """
                    .formatted(PHOTO.length);
    @LocalServerPort int port;
    @Autowired ObjectMapper json;
    @Autowired MemoryAssetRepository assets;
    @MockitoBean MediaStorage storage;
    @MockitoBean MediaPreviewService previews;

    @Test
    void gatewayAssertionsStaySeparateFromTheBrowserCookie() throws Exception {
        String marker = "X-Platform-Mobile";
        String client = "gugum-mobile";
        String sync = "/api/me/sync";
        String path = BASE + "duplicate-candidates";
        try (var http = HttpClient.newHttpClient()) {
            String token = csrfToken(http);
            String cookie = "XSRF-TOKEN=" + token;
            send(http, request(sync).header(marker, client).header(marker, client), 401);
            send(http, request(sync).header(marker, client).header("Cookie", cookie), 401);
            send(http, request(sync).header(marker, client), 200);
            send(
                    http,
                    request(path)
                            .header(marker, client)
                            .header("Content-Type", "application/json")
                            .POST(BodyPublishers.ofString("{\"sizes\":[123]}")),
                    200);
            send(
                    http,
                    write(path, cookie, token)
                            .header("Content-Type", "application/json")
                            .POST(BodyPublishers.ofString("{\"sizes\":[123]}")),
                    200);
        }
    }

    @Test
    void twoParallelWorkersCanReuseOneCsrfCookieAcrossAFullBatch() throws Exception {
        doAnswer(
                        call -> {
                            call.getArgument(1, InputStream.class)
                                    .transferTo(OutputStream.nullOutputStream());
                            return null;
                        })
                .when(storage)
                .put(any(), any(), anyLong(), any());
        try (var http = HttpClient.newBuilder().version(HttpClient.Version.HTTP_1_1).build();
                var workers = Executors.newFixedThreadPool(2)) {
            String token = csrfToken(http);
            String cookie = "XSRF-TOKEN=" + token;
            var first = workers.submit(() -> runBatch(http, cookie, token, true));
            var second = workers.submit(() -> runBatch(http, cookie, token, false));
            long memoryId = first.get();
            second.get();
            downloadWithMobileGrant(http, memoryId);
            send(http, request("/api/auth/me").header("Cookie", cookie).GET(), 200);
        }
    }

    private void downloadWithMobileGrant(HttpClient http, long memoryId) throws Exception {
        doAnswer(call -> new ByteArrayInputStream(PHOTO)).when(storage).open(any());
        var archive =
                request(BASE + "download-archive")
                        .header("X-Platform-Mobile", "gugum-mobile")
                        .header("Content-Type", "application/json")
                        .POST(BodyPublishers.ofString("{\"memoryIds\":[" + memoryId + "]}"))
                        .build();
        var response = http.send(archive, BodyHandlers.ofByteArray());
        assertThat(response.statusCode()).isEqualTo(200);
        try (var zip = new ZipInputStream(new ByteArrayInputStream(response.body()))) {
            assertThat(zip.getNextEntry().getName()).isEqualTo("001-photo.jpg");
            assertThat(zip.readAllBytes()).isEqualTo(PHOTO);
            assertThat(zip.getNextEntry()).isNull();
        }
    }

    @Test
    void switchedAccountCannotStartContinueOrCompleteAnUpload() throws Exception {
        try (var http = HttpClient.newHttpClient()) {
            String token = csrfToken(http);
            String cookie = "XSRF-TOKEN=" + token;
            String path = BASE + "uploads";
            long before = assets.count();
            for (var invalid :
                    List.of(
                            switched(path, cookie, token),
                            write(path, cookie, token).header(EXPECTED_SUBJECT, ""),
                            write(path, cookie, token).header(EXPECTED_SUBJECT, "malformed"),
                            write(path, cookie, token)
                                    .header(EXPECTED_SUBJECT, SUBJECT)
                                    .header(EXPECTED_SUBJECT, SUBJECT))) {
                assertThat(createStatus(http, invalid)).isEqualTo(403);
            }
            assertThat(assets.count()).isEqualTo(before);
            var created =
                    send(
                            http,
                            write(path, cookie, token)
                                    .header(EXPECTED_SUBJECT, SUBJECT)
                                    .header("Content-Type", "application/json")
                                    .POST(BodyPublishers.ofString(METADATA)),
                            201);
            String asset = assetPath(created);
            send(
                    http,
                    switched(asset + "/upload", cookie, token)
                            .header("Content-Type", "image/jpeg")
                            .PUT(BodyPublishers.ofByteArray(PHOTO)),
                    403);
            send(
                    http,
                    switched(asset + "/complete", cookie, token).POST(BodyPublishers.noBody()),
                    403);
            verifyNoInteractions(storage);
        }
    }

    private HttpRequest.Builder switched(String path, String cookie, String token) {
        return write(path, cookie, token)
                .header(EXPECTED_SUBJECT, SUBJECT)
                .setHeader("X-authentik-uid", "c".repeat(64));
    }

    @Test
    void duplicateLookupRequiresSameSubjectOriginAndCsrf() throws Exception {
        try (var http = HttpClient.newHttpClient()) {
            String token = csrfToken(http);
            String cookie = "XSRF-TOKEN=" + token;
            String path = BASE + "duplicate-candidates";
            for (var invalid :
                    List.of(
                            switched(path, cookie, token),
                            write(path, cookie, "stale"),
                            write(path, cookie, token)
                                    .setHeader("Origin", "https://other.example.test"))) {
                assertThat(createStatus(http, invalid)).isEqualTo(403);
            }
            send(
                    http,
                    write(path, cookie, token)
                            .header(EXPECTED_SUBJECT, SUBJECT)
                            .header("Content-Type", "application/json")
                            .POST(BodyPublishers.ofString("{\"sizes\":[123]}")),
                    200);
        }
    }

    @Test
    void uploadStillRequiresMatchingCsrfOriginAndAuthorizedIdentity() throws Exception {
        try (var http = HttpClient.newHttpClient()) {
            String token = csrfToken(http);
            String cookie = "XSRF-TOKEN=" + token;
            String path = BASE + "uploads";
            for (var invalid :
                    List.of(
                            write(path, cookie, "stale"),
                            request(path).header("Origin", ORIGIN).header("Cookie", cookie),
                            request(path).header("Origin", ORIGIN).header("X-XSRF-TOKEN", token),
                            write(path, cookie, token)
                                    .setHeader("Origin", "https://other.example.test"))) {
                assertThat(createStatus(http, invalid)).isEqualTo(403);
            }
            assertThat(
                            createStatus(
                                    http,
                                    write(path, cookie, token)
                                            .header(EXPECTED_SUBJECT, SUBJECT)
                                            .setHeader("X-authentik-groups", "other")))
                    .isEqualTo(401);
            var owner =
                    send(
                            http,
                            write("/api/collections", cookie, token)
                                    .header("Content-Type", "application/json")
                                    .POST(BodyPublishers.ofString("{\"name\":\"Private\"}")),
                            201);
            long id = json.readTree(owner.body()).required("id").asLong();
            var stranger =
                    write("/api/collections/" + id + "/memories/uploads", cookie, token)
                            .setHeader("X-authentik-uid", "b".repeat(64));
            assertThat(createStatus(http, stranger)).isEqualTo(403);
        }
    }

    private int createStatus(HttpClient http, HttpRequest.Builder builder) throws Exception {
        var request =
                builder.header("Content-Type", "application/json")
                        .POST(BodyPublishers.ofString(METADATA))
                        .build();
        return http.send(request, BodyHandlers.discarding()).statusCode();
    }

    private String csrfToken(HttpClient http) throws Exception {
        var csrf = http.send(request("/api/auth/csrf").GET().build(), BodyHandlers.ofString());
        assertThat(csrf.statusCode()).isEqualTo(200);
        String token = json.readTree(csrf.body()).required("token").asText();
        String cookie = csrf.headers().firstValue("set-cookie").orElseThrow();
        assertThat(cookie.startsWith("XSRF-TOKEN=" + token + ";")).isTrue();
        assertThat(cookie.contains("Secure") && cookie.contains("SameSite=Strict")).isTrue();
        assertThat(csrf.headers().allValues("set-cookie").size()).isEqualTo(1);
        return token;
    }

    private String assetPath(HttpResponse<String> response) throws Exception {
        var item = json.readTree(response.body());
        return BASE
                + item.required("memoryId").asLong()
                + "/assets/"
                + item.required("assetId").asText();
    }

    private long runBatch(HttpClient http, String cookie, String token, boolean guarded)
            throws Exception {
        java.util.function.Function<String, HttpRequest.Builder> upload =
                path -> {
                    var builder = write(path, cookie, token);
                    return guarded ? builder.header(EXPECTED_SUBJECT, SUBJECT) : builder;
                };
        long memoryId = 0;
        for (int i = 0; i < 8; i++) {
            var response =
                    send(
                            http,
                            upload.apply(BASE + "uploads")
                                    .header("Content-Type", "application/json")
                                    .POST(BodyPublishers.ofString(METADATA)),
                            201);
            String path = assetPath(response);
            memoryId = json.readTree(response.body()).required("memoryId").asLong();
            send(
                    http,
                    upload.apply(path + "/upload")
                            .header("Content-Type", "image/jpeg")
                            .PUT(BodyPublishers.ofByteArray(PHOTO)),
                    204);
            send(http, upload.apply(path + "/complete").POST(BodyPublishers.noBody()), 200);
        }
        return memoryId;
    }

    private HttpResponse<String> send(HttpClient http, HttpRequest.Builder request, int status)
            throws Exception {
        var response = http.send(request.build(), BodyHandlers.ofString());
        assertThat(response.statusCode()).isEqualTo(status);
        boolean changesCookies =
                response.headers().allValues("set-cookie").stream()
                        .anyMatch(
                                header ->
                                        header.startsWith("XSRF-TOKEN=")
                                                || header.startsWith("JSESSIONID="));
        assertThat(changesCookies)
                .as("Routine requests must preserve the CSRF cookie without creating a session")
                .isFalse();
        return response;
    }

    private HttpRequest.Builder request(String path) {
        return HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + port + path))
                .timeout(Duration.ofSeconds(20))
                .header("X-authentik-uid", SUBJECT)
                .header("X-authentik-groups", "gugum-users");
    }

    private HttpRequest.Builder write(String path, String cookie, String token) {
        return request(path)
                .header("Cookie", cookie)
                .header("X-XSRF-TOKEN", token)
                .header("Origin", ORIGIN);
    }
}
