package com.gugum.familyservice;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.util.Map;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.ConfigDataApplicationContextInitializer;
import org.springframework.context.support.GenericApplicationContext;
import org.springframework.core.env.Environment;
import org.springframework.core.env.SystemEnvironmentPropertySource;
import org.springframework.mock.env.MockEnvironment;

class RuntimeConfigurationTest {
    @Test
    void platformConsumesTheSharedEnvironment() {
        var env =
                configuration(
                        Map.of(
                                "POSTGRES_URL", "postgresql://db:5432/archive",
                                "POSTGRES_USERNAME", "archive_app",
                                "POSTGRES_PASSWORD", "test-password",
                                "SILO_ENDPOINT", "http://silo.platform.svc.cluster.local:9000",
                                "SILO_BUCKET", "archive",
                                "SILO_ACCESS_KEY", "test-key",
                                "SILO_SECRET_KEY", "test-secret",
                                "MEDIA_PUBLIC_ENDPOINTS", "https://portal.example",
                                "MEDIA_PUBLIC_PATH_PREFIX", "/signed-media/gugum"),
                        "platform");

        assertThat(env.getProperty("spring.datasource.url"))
                .isEqualTo("jdbc:postgresql://db:5432/archive");
        assertThat(env.getProperty("spring.datasource.username")).isEqualTo("archive_app");
        assertThat(env.getProperty("spring.datasource.password")).isEqualTo("test-password");
        assertThat(env.getProperty("app.media.s3.endpoint"))
                .isEqualTo("http://silo.platform.svc.cluster.local:9000");
        assertThat(env.getProperty("app.media.s3.bucket")).isEqualTo("archive");
        assertThat(env.getProperty("app.media.s3.access-key")).isEqualTo("test-key");
        assertThat(env.getProperty("app.media.s3.secret-key")).isEqualTo("test-secret");
        assertThat(env.getProperty("app.media.s3.public-endpoints"))
                .isEqualTo("https://portal.example");
        assertThat(env.getProperty("app.media.s3.public-path-prefix"))
                .isEqualTo("/signed-media/gugum");
    }

    @Test
    void gatewayUsesTheProtectedSubjectAndPublicOrigin() {
        var env =
                configuration(
                        Map.of(
                                "PUBLIC_ORIGIN", "https://portal.example",
                                "LOGOUT_URL", "https://portal.example/sign_out",
                                "BOOTSTRAP_OWNER_SUBJECT", "a".repeat(64)),
                        "platform");

        assertThat(env.getProperty("app.security.public-origin"))
                .isEqualTo("https://portal.example");
        assertThat(env.getProperty("app.security.logout-url"))
                .isEqualTo("https://portal.example/sign_out");
        assertThat(env.getProperty("app.security.bootstrap-owner-subject"))
                .isEqualTo("a".repeat(64));
    }

    @Test
    void missingCredentialsDoNotFallBackToLocalDefaults() {
        var env = configuration(Map.of(), "platform");
        assertThatThrownBy(() -> env.getProperty("spring.datasource.password"))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessageContaining("POSTGRES_PASSWORD");
        assertThatThrownBy(() -> env.getProperty("app.media.s3.secret-key"))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessageContaining("SILO_SECRET_KEY");
    }

    @Test
    void composeCanStillOverrideTheDataSourceAndUseLocalAuthentication() {
        var env =
                configuration(
                        Map.of(
                                "SPRING_DATASOURCE_URL", "jdbc:postgresql://postgres:5432/local",
                                "SPRING_DATASOURCE_USERNAME", "local",
                                "SPRING_DATASOURCE_PASSWORD", "local-password",
                                "JWT_SECRET", "local-test-secret",
                                "BOOTSTRAP_OWNER_EMAIL", "owner@example.test",
                                "MEDIA_PUBLIC_PATH_PREFIX", ""));

        assertThat(env.getProperty("spring.datasource.url"))
                .isEqualTo("jdbc:postgresql://postgres:5432/local");
        assertThat(env.getProperty("spring.datasource.username")).isEqualTo("local");
        assertThat(env.getProperty("spring.datasource.password")).isEqualTo("local-password");
        assertThat(env.getProperty("app.security.jwt-secret")).isEqualTo("local-test-secret");
        assertThat(env.getProperty("app.bootstrap.owner-email")).isEqualTo("owner@example.test");
        assertThat(env.getProperty("app.media.s3.public-path-prefix")).isEmpty();
        assertThat(env.getProperty("app.security.bootstrap-owner-subject")).isNull();
    }

    private Environment configuration(Map<String, Object> variables, String... profiles) {
        var env = new MockEnvironment();
        env.getPropertySources()
                .addFirst(new SystemEnvironmentPropertySource("systemEnvironment", variables));
        env.setActiveProfiles("k8s");
        for (var profile : profiles) {
            env.addActiveProfile(profile);
        }
        try (var context = new GenericApplicationContext()) {
            context.setEnvironment(env);
            new ConfigDataApplicationContextInitializer().initialize(context);
            return env;
        }
    }
}
