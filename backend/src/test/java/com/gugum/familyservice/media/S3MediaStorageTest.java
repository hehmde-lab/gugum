package com.gugum.familyservice.media;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.context.request.ServletRequestAttributes;

class S3MediaStorageTest {

    @AfterEach
    void clearRequest() {
        RequestContextHolder.resetRequestAttributes();
    }

    private S3MediaStorage storage(String endpoints) {
        return new S3MediaStorage("http://silo:9000", endpoints,
                "/media", "accesskey", "secretkey", "gugum-media", 900);
    }

    private void requestWithHost(String host) {
        MockHttpServletRequest request = new MockHttpServletRequest();
        request.addHeader("Host", host);
        request.addHeader("X-Forwarded-Host", "attacker.example");
        request.addHeader("X-Forwarded-Proto", "http");
        RequestContextHolder.setRequestAttributes(new ServletRequestAttributes(request));
    }

    @Test
    void signsEachConfiguredOriginUsingTheRequestHostAndConfiguredScheme() {
        S3MediaStorage storage = storage("http://hehmde-pi.local,https://gugum.example.ts.net");
        requestWithHost("hehmde-pi.local");
        String local = storage.createUploadUrl("photo.jpg");
        requestWithHost("gugum.example.ts.net");
        String remote = storage.createUploadUrl("photo.jpg");
        assertThat(local).startsWith("http://hehmde-pi.local/media/gugum-media/photo.jpg?");
        assertThat(remote).startsWith("https://gugum.example.ts.net/media/gugum-media/photo.jpg?");
        assertThat(local).contains("X-Amz-Signature=");
        assertThat(remote).contains("X-Amz-Signature=");
        assertThat(local.substring(local.indexOf("X-Amz-Signature=")))
                .isNotEqualTo(remote.substring(remote.indexOf("X-Amz-Signature=")));
    }

    @Test
    void rejectsUntrustedAndAmbiguousRequestHosts() {
        S3MediaStorage storage = storage("http://hehmde-pi.local:8080,https://gugum.example.ts.net");
        requestWithHost("hehmde-pi.local:8080");
        assertThat(storage.createViewUrl("photo.jpg")).startsWith("http://hehmde-pi.local:8080/media/");
        requestWithHost("attacker.example");
        assertThatThrownBy(() -> storage.createViewUrl("photo.jpg"))
                .isInstanceOf(S3MediaStorage.MediaStorageException.class)
                .hasRootCauseInstanceOf(IllegalArgumentException.class);
        requestWithHost("hehmde-pi.local:8080@attacker.example");
        assertThatThrownBy(() -> storage.createViewUrl("photo.jpg"))
                .isInstanceOf(S3MediaStorage.MediaStorageException.class);
    }

    @Test
    void rejectsInvalidOrAmbiguousConfiguredOrigins() {
        assertThatThrownBy(() -> storage("https://user@example.com"))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> storage("https://example.com/path"))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> storage("http://example.com,https://example.com"))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> storage(""))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> storage("http://example.com,"))
                .isInstanceOf(IllegalArgumentException.class);
    }

    @Test
    void usesFirstConfiguredOriginWhenNoRequestIsActive() {
        S3MediaStorage storage = storage("http://first.example:8080,https://second.example");
        assertThat(storage.createViewUrl("photo.jpg"))
                .startsWith("http://first.example:8080/media/gugum-media/photo.jpg?");
    }

    @Test
    void stillRejectsUnknownHostWhenOnlyOneOriginIsConfigured() {
        S3MediaStorage storage = storage("http://first.example");
        requestWithHost("attacker.example");
        assertThatThrownBy(() -> storage.createUploadUrl("photo.jpg"))
                .isInstanceOf(S3MediaStorage.MediaStorageException.class)
                .hasRootCauseInstanceOf(IllegalArgumentException.class);
    }

    @Test
    void exposesAPresignedPathUnderTheSharedMediaRouteWithoutChangingItsSignature() {
        String published = S3MediaStorage.publishUnderPrefix(
                "https://hehmde.com/gugum-media/families/single/photo%20one.jpg?X-Amz-Signature=abc%2B123",
                "/media");

        assertThat(published).isEqualTo(
                "https://hehmde.com/media/gugum-media/families/single/photo%20one.jpg?X-Amz-Signature=abc%2B123");
    }

    @Test
    void leavesTheSignedUrlUnchangedWhenNoPublicPrefixIsConfigured() {
        String signedUrl = "https://hehmde.com/gugum-media/photo.jpg?X-Amz-Signature=abc";

        assertThat(S3MediaStorage.publishUnderPrefix(signedUrl, "")).isEqualTo(signedUrl);
    }
}
