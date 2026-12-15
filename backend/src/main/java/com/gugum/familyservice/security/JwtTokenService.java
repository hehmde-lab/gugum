package com.gugum.familyservice.security;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.time.Clock;
import java.time.Instant;
import java.util.Base64;
import java.util.Map;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.env.Environment;
import org.springframework.stereotype.Service;

@org.springframework.context.annotation.Profile("!platform")
@Service
public class JwtTokenService {
    private static final Base64.Encoder URL_ENCODER = Base64.getUrlEncoder().withoutPadding();
    private static final Base64.Decoder URL_DECODER = Base64.getUrlDecoder();
    private static final String HEADER = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9";
    private final ObjectMapper objectMapper;
    private final byte[] secret;
    private final long ttlSeconds;
    private final Clock clock = Clock.systemUTC();

    public JwtTokenService(
            ObjectMapper objectMapper,
            @Value("${app.security.jwt-secret:}") String configuredSecret,
            @Value("${app.security.jwt-ttl-seconds:3600}") long ttlSeconds,
            Environment environment) {
        this.objectMapper = objectMapper;
        if (environment.matchesProfiles("k8s") && configuredSecret.isBlank()) {
            throw new IllegalStateException("JWT_SECRET must be set for Kubernetes deployments");
        }
        if (!configuredSecret.isBlank() && configuredSecret.length() < 32) {
            throw new IllegalStateException("JWT_SECRET must contain at least 32 characters");
        }
        this.secret =
                configuredSecret.isBlank()
                        ? randomSecret()
                        : configuredSecret.getBytes(StandardCharsets.UTF_8);
        this.ttlSeconds = ttlSeconds;
    }

    public String createToken(AppUserPrincipal principal) {
        Instant now = clock.instant();
        String payload =
                encodeJson(
                        Map.of(
                                "sub",
                                principal.getUsername(),
                                "iat",
                                now.getEpochSecond(),
                                "exp",
                                now.plusSeconds(ttlSeconds).getEpochSecond()));
        String unsigned = HEADER + "." + payload;
        return unsigned + "." + sign(unsigned);
    }

    public String getSubject(String token) {
        String[] parts = token.split("\\.");
        if (parts.length != 3
                || !MessageDigest.isEqual(
                        sign(parts[0] + "." + parts[1]).getBytes(StandardCharsets.US_ASCII),
                        parts[2].getBytes(StandardCharsets.US_ASCII))) {
            throw new InvalidTokenException();
        }
        try {
            JsonNode payload = objectMapper.readTree(URL_DECODER.decode(parts[1]));
            if (!payload.hasNonNull("sub")
                    || !payload.hasNonNull("exp")
                    || payload.get("exp").asLong() <= clock.instant().getEpochSecond()) {
                throw new InvalidTokenException();
            }
            return payload.get("sub").asText();
        } catch (IllegalArgumentException | IOException exception) {
            throw new InvalidTokenException();
        }
    }

    private String encodeJson(Map<String, Object> claims) {
        try {
            return URL_ENCODER.encodeToString(objectMapper.writeValueAsBytes(claims));
        } catch (JsonProcessingException exception) {
            throw new IllegalStateException("Unable to create access token", exception);
        }
    }

    private String sign(String value) {
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(secret, "HmacSHA256"));
            return URL_ENCODER.encodeToString(
                    mac.doFinal(value.getBytes(StandardCharsets.US_ASCII)));
        } catch (Exception exception) {
            throw new IllegalStateException("Unable to sign access token", exception);
        }
    }

    private static byte[] randomSecret() {
        byte[] bytes = new byte[32];
        new SecureRandom().nextBytes(bytes);
        return bytes;
    }

    public static class InvalidTokenException extends RuntimeException {}
}
