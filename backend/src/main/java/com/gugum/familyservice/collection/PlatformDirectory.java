package com.gugum.familyservice.collection;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.net.URI;
import java.io.ByteArrayInputStream;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.security.cert.Certificate;
import java.security.cert.CertificateFactory;
import java.security.cert.X509Certificate;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.CompletionStage;
import java.util.concurrent.Flow;
import java.util.concurrent.TimeUnit;
import javax.net.ssl.SSLContext;
import javax.net.ssl.TrustManagerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Profile;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

/** Narrow projection of the platform directory. The caller must authorize collection management first. */
@Service
@Profile("platform")
public class PlatformDirectory {
    private final String origin;
    private final String token;
    private final ObjectMapper json;
    private final HttpClient client;

    @org.springframework.beans.factory.annotation.Autowired
    public PlatformDirectory(@Value("${app.directory.api-url:}") String origin,
            @Value("${app.directory.api-token:}") String token,
            @Value("${app.directory.ca-pem:}") String caPem, ObjectMapper json) {
        this(origin, token, json, directoryClient(caPem));
    }

    PlatformDirectory(String origin, String token, ObjectMapper json, HttpClient client) {
        this.origin = origin;
        this.token = token;
        this.json = json;
        this.client = client;
    }

    public List<Entry> eligibleUsers() {
        try {
            URI base = URI.create(origin);
            if (!"https".equals(base.getScheme()) || base.getHost() == null || base.getUserInfo() != null
                    || base.getQuery() != null || base.getFragment() != null
                    || !(base.getPath().isEmpty() || base.getPath().equals("/")) || token.isBlank()) {
                throw new IllegalStateException("directory is not configured");
            }
            List<Entry> result = new ArrayList<>();
            for (int page = 1; page <= 10; page++) {
                URI uri = base.resolve("/api/v3/core/users/?groups_by_name=gugum-users&is_active=true&page_size=100&page=" + page);
                HttpRequest request = HttpRequest.newBuilder(uri).timeout(Duration.ofSeconds(5))
                        .header("Authorization", "Bearer " + token).header("Accept", "application/json").GET().build();
                var pending = client.sendAsync(request, info -> new LimitedBody());
                HttpResponse<byte[]> response;
                try {
                    response = pending.get(5, TimeUnit.SECONDS);
                } catch (java.util.concurrent.TimeoutException ex) {
                    pending.cancel(true);
                    throw ex;
                } catch (InterruptedException ex) {
                    pending.cancel(true);
                    Thread.currentThread().interrupt();
                    throw ex;
                }
                if (response.statusCode() != 200) throw new IllegalStateException("directory rejected request");
                JsonNode root = json.readTree(response.body());
                JsonNode results = root.path("results"), pagination = root.path("pagination");
                if (!results.isArray() || !pagination.path("total_pages").canConvertToInt()) {
                    throw new IllegalStateException("invalid directory response");
                }
                int totalPages = pagination.path("total_pages").asInt();
                if (totalPages < 0 || totalPages > 10) throw new IllegalStateException("directory page limit exceeded");
                for (JsonNode user : results) {
                    String uid = user.path("uid").asText(), email = user.path("email").asText();
                    boolean eligible = user.path("is_active").isBoolean() && user.path("is_active").asBoolean()
                            && user.path("groups_obj").isArray()
                            && List.of("internal", "external").contains(user.path("type").asText());
                    boolean member = false;
                    for (JsonNode group : user.path("groups_obj")) member |= "gugum-users".equals(group.path("name").asText());
                    if (eligible && member && uid.matches("[a-f0-9]{64}") && email.length() <= 320
                            && email.matches("[^\\s@]+@[^\\s@]+")) {
                        String name = user.path("name").asText("");
                        if (name.length() > 255) throw new IllegalStateException("invalid directory name");
                        result.add(new Entry(uid, email, name));
                    }
                }
                if (page >= totalPages) return List.copyOf(result);
            }
            throw new IllegalStateException("directory page limit exceeded");
        } catch (Exception ex) {
            throw unavailable();
        }
    }

    private static ResponseStatusException unavailable() {
        return new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Platform directory unavailable");
    }

    private static HttpClient directoryClient(String caPem) {
        HttpClient.Builder builder = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(3))
                .followRedirects(HttpClient.Redirect.NEVER);
        if (caPem.isBlank()) return builder.build();
        try {
            var factory = CertificateFactory.getInstance("X.509");
            var certificates = factory.generateCertificates(new ByteArrayInputStream(caPem.getBytes(StandardCharsets.US_ASCII)));
            if (certificates.isEmpty() || certificates.size() > 4) throw new IllegalArgumentException("invalid CA bundle");
            KeyStore store = KeyStore.getInstance(KeyStore.getDefaultType());
            store.load(null, null);
            int index = 0;
            for (Certificate cert : certificates) {
                if (!(cert instanceof X509Certificate x509) || x509.getBasicConstraints() < 0) {
                    throw new IllegalArgumentException("directory trust anchor must be a CA");
                }
                store.setCertificateEntry("directory-ca-" + index++, cert);
            }
            TrustManagerFactory managers = TrustManagerFactory.getInstance(TrustManagerFactory.getDefaultAlgorithm());
            managers.init(store);
            SSLContext context = SSLContext.getInstance("TLS");
            context.init(null, managers.getTrustManagers(), null);
            return builder.sslContext(context).build();
        } catch (Exception ex) {
            throw new IllegalStateException("Invalid platform directory CA", ex);
        }
    }

    private static final class LimitedBody implements HttpResponse.BodySubscriber<byte[]> {
        private final HttpResponse.BodySubscriber<byte[]> delegate = HttpResponse.BodySubscribers.ofByteArray();
        private Flow.Subscription subscription;
        private long bytes;
        @Override public CompletionStage<byte[]> getBody() { return delegate.getBody(); }
        @Override public void onSubscribe(Flow.Subscription value) { subscription = value; delegate.onSubscribe(value); }
        @Override public void onNext(List<ByteBuffer> buffers) {
            for (ByteBuffer buffer : buffers) bytes += buffer.remaining();
            if (bytes > 1_048_576) {
                subscription.cancel();
                delegate.onError(new IllegalStateException("directory response too large"));
            } else delegate.onNext(buffers);
        }
        @Override public void onError(Throwable error) { delegate.onError(error); }
        @Override public void onComplete() { delegate.onComplete(); }
    }

    public record Entry(String subject, String email, String name) { }
}
