package com.gugum.familyservice.media;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;

class MinioMediaStorageTest {

    @Test
    void exposesAPresignedPathUnderTheSharedMediaRouteWithoutChangingItsSignature() {
        String published = MinioMediaStorage.publishUnderPrefix(
                "https://hehmde.com/gugum-media/families/single/photo%20one.jpg?X-Amz-Signature=abc%2B123",
                "/media");

        assertThat(published).isEqualTo(
                "https://hehmde.com/media/gugum-media/families/single/photo%20one.jpg?X-Amz-Signature=abc%2B123");
    }

    @Test
    void leavesTheSignedUrlUnchangedWhenNoPublicPrefixIsConfigured() {
        String signedUrl = "https://hehmde.com/gugum-media/photo.jpg?X-Amz-Signature=abc";

        assertThat(MinioMediaStorage.publishUnderPrefix(signedUrl, "")).isEqualTo(signedUrl);
    }
}
