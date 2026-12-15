package com.gugum.familyservice.media;

import io.minio.GetObjectArgs;
import io.minio.GetPresignedObjectUrlArgs;
import io.minio.MinioClient;
import io.minio.PutObjectArgs;
import io.minio.RemoveObjectArgs;
import io.minio.StatObjectArgs;
import io.minio.http.Method;
import jakarta.servlet.http.HttpServletRequest;
import java.io.InputStream;
import java.net.URI;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.TimeUnit;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.context.request.ServletRequestAttributes;

@Service
public class S3MediaStorage implements MediaStorage {
    private final MinioClient internalClient;
    private final MinioClient publicUrlClient;
    private final Map<String, MinioClient> originClients;
    private final String bucket;
    private final int urlExpirySeconds;
    private final String publicPathPrefix;

    public S3MediaStorage(
            @Value("${app.media.s3.endpoint}") String endpoint,
            @Value("${app.media.s3.public-endpoints}") String publicEndpoints,
            @Value("${app.media.s3.public-path-prefix:}") String publicPathPrefix,
            @Value("${app.media.s3.access-key}") String accessKey,
            @Value("${app.media.s3.secret-key}") String secretKey,
            @Value("${app.media.s3.bucket}") String bucket,
            @Value("${app.media.url-expiry-seconds:900}") int urlExpirySeconds) {
        if (accessKey.isBlank() || secretKey.isBlank()) {
            throw new IllegalStateException(
                    "SILO_ACCESS_KEY and SILO_SECRET_KEY must be configured");
        }
        this.internalClient = client(endpoint, accessKey, secretKey);
        this.originClients = configuredOrigins(publicEndpoints, accessKey, secretKey);
        this.publicUrlClient = originClients.values().iterator().next();
        this.bucket = bucket;
        this.urlExpirySeconds = urlExpirySeconds;
        this.publicPathPrefix = normalizePublicPathPrefix(publicPathPrefix);
    }

    @Override
    public String createUploadUrl(String objectKey) {
        return presigned(Method.PUT, objectKey);
    }

    @Override
    public String createDownloadUrl(String objectKey, String filename) {
        String safeFilename = filename.replaceAll("[\\r\\n\\\"]", "_");
        return presigned(
                Method.GET,
                objectKey,
                Map.of(
                        "response-content-disposition",
                        "attachment; filename=\"" + safeFilename + "\""));
    }

    @Override
    public String createViewUrl(String objectKey) {
        return presigned(Method.GET, objectKey);
    }

    @Override
    public InputStream open(String objectKey) {
        try {
            return internalClient.getObject(
                    GetObjectArgs.builder().bucket(bucket).object(objectKey).build());
        } catch (Exception exception) {
            throw new MediaStorageException("Unable to read media", exception);
        }
    }

    @Override
    public void put(String objectKey, InputStream content, long sizeBytes, String contentType) {
        try {
            internalClient.putObject(
                    PutObjectArgs.builder().bucket(bucket).object(objectKey).stream(
                                    content, sizeBytes, -1)
                            .contentType(contentType)
                            .build());
        } catch (Exception exception) {
            throw new MediaStorageException("Unable to store generated media preview", exception);
        }
    }

    @Override
    public StoredObject stat(String objectKey) {
        try {
            var object =
                    internalClient.statObject(
                            StatObjectArgs.builder().bucket(bucket).object(objectKey).build());
            return new StoredObject(object.size(), object.contentType());
        } catch (Exception exception) {
            throw new MediaStorageException("Unable to read uploaded media", exception);
        }
    }

    @Override
    public void delete(String objectKey) {
        try {
            internalClient.removeObject(
                    RemoveObjectArgs.builder().bucket(bucket).object(objectKey).build());
        } catch (Exception exception) {
            throw new MediaStorageException("Unable to delete media", exception);
        }
    }

    private String presigned(Method method, String objectKey) {
        return presigned(method, objectKey, Map.of());
    }

    private String presigned(
            Method method, String objectKey, Map<String, String> extraQueryParams) {
        try {
            String signedUrl =
                    publicClientForRequest()
                            .getPresignedObjectUrl(
                                    GetPresignedObjectUrlArgs.builder()
                                            .method(method)
                                            .bucket(bucket)
                                            .object(objectKey)
                                            .extraQueryParams(extraQueryParams)
                                            .expiry(urlExpirySeconds, TimeUnit.SECONDS)
                                            .build());
            return publishUnderPrefix(signedUrl, publicPathPrefix);
        } catch (Exception exception) {
            throw new MediaStorageException("Unable to create media access URL", exception);
        }
    }

    private MinioClient publicClientForRequest() {
        if (!(RequestContextHolder.getRequestAttributes()
                instanceof ServletRequestAttributes attributes)) {
            return publicUrlClient;
        }
        HttpServletRequest request = attributes.getRequest();
        String host = request.getHeader("Host");
        MinioClient selected =
                host == null ? null : originClients.get(host.toLowerCase(Locale.ROOT));
        if (selected == null) {
            throw new IllegalArgumentException("Request host is not an allowed media origin");
        }
        return selected;
    }

    private static Map<String, MinioClient> configuredOrigins(
            String configured, String accessKey, String secretKey) {
        if (configured == null || configured.isBlank()) {
            throw new IllegalArgumentException(
                    "At least one media public endpoint must be configured");
        }
        Map<String, MinioClient> origins = new LinkedHashMap<>();
        for (String item : configured.split(",", -1)) {
            String endpoint = item.trim();
            URI uri = URI.create(endpoint);
            if (!("http".equals(uri.getScheme()) || "https".equals(uri.getScheme()))
                    || uri.getHost() == null
                    || uri.getRawUserInfo() != null
                    || uri.getRawQuery() != null
                    || uri.getRawFragment() != null
                    || (uri.getRawPath() != null && !uri.getRawPath().isEmpty())) {
                throw new IllegalArgumentException(
                        "Media public endpoints must be absolute HTTP(S) origins without paths");
            }
            String authority = uri.getRawAuthority().toLowerCase(Locale.ROOT);
            if (origins.putIfAbsent(authority, client(endpoint, accessKey, secretKey)) != null) {
                throw new IllegalArgumentException("Duplicate media public endpoint authority");
            }
        }
        return java.util.Collections.unmodifiableMap(origins);
    }

    private static MinioClient client(String endpoint, String accessKey, String secretKey) {
        return MinioClient.builder()
                .endpoint(endpoint)
                .credentials(accessKey, secretKey)
                .region("us-east-1")
                .build();
    }

    /**
     * Signs the path Silo receives, then exposes it beneath the shared site's media route. The
     * ingress must remove this prefix and preserve the original Host header before forwarding the
     * request to Silo; otherwise the S3 signature will not validate.
     */
    static String publishUnderPrefix(String signedUrl, String publicPathPrefix) {
        if (publicPathPrefix.isEmpty()) {
            return signedUrl;
        }

        URI uri = URI.create(signedUrl);
        if (uri.getScheme() == null || uri.getRawAuthority() == null || uri.getRawPath() == null) {
            throw new IllegalArgumentException("Signed media URL must be an absolute URL");
        }
        return uri.getScheme()
                + "://"
                + uri.getRawAuthority()
                + publicPathPrefix
                + uri.getRawPath()
                + (uri.getRawQuery() == null ? "" : "?" + uri.getRawQuery());
    }

    private static String normalizePublicPathPrefix(String value) {
        if (value == null || value.isBlank() || "/".equals(value.trim())) {
            return "";
        }
        String prefix = value.trim();
        if (!prefix.startsWith("/")) {
            prefix = "/" + prefix;
        }
        return prefix.endsWith("/") ? prefix.substring(0, prefix.length() - 1) : prefix;
    }

    public static class MediaStorageException extends RuntimeException {
        public MediaStorageException(String message, Throwable cause) {
            super(message, cause);
        }
    }
}
