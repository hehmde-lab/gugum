package com.gugum.familyservice.memory;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.DeserializationFeature;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.gugum.familyservice.collection.RequestActor;
import jakarta.validation.Valid;
import jakarta.validation.Validator;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Positive;
import jakarta.validation.constraints.PositiveOrZero;
import jakarta.validation.constraints.Size;
import java.io.IOException;
import java.io.InputStream;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping(
        value = "/api/collections/{collectionId}/memories",
        consumes = MediaType.APPLICATION_JSON_VALUE)
class DuplicateController {
    private static final int MAX_BODY_BYTES = 64 * 1024;
    private final DuplicateService duplicates;
    private final ObjectMapper json;
    private final Validator validator;
    private final LinkedHashMap<String, Window> windows = new LinkedHashMap<>();

    DuplicateController(DuplicateService duplicates, ObjectMapper json, Validator validator) {
        this.duplicates = duplicates;
        this.json = json;
        this.validator = validator;
    }

    @PostMapping("/duplicate-candidates")
    DuplicateCandidates candidates(
            @PathVariable long collectionId, InputStream input, Authentication authentication)
            throws IOException {
        var actor = lookupActor(authentication);
        return duplicates.candidates(collectionId, body(input, SizeRequest.class).sizes(), actor);
    }

    @PostMapping("/duplicate-matches")
    DuplicatePage matches(
            @PathVariable long collectionId, InputStream input, Authentication authentication)
            throws IOException {
        var actor = lookupActor(authentication);
        return duplicates.matches(collectionId, body(input, MatchRequest.class), actor);
    }

    @PostMapping("/duplicate-recheck")
    DuplicatePage recheck(
            @PathVariable long collectionId, InputStream input, Authentication authentication)
            throws IOException {
        var actor = lookupActor(authentication);
        return duplicates.recheck(collectionId, body(input, RecheckRequest.class), actor);
    }

    @PostMapping("/duplicate-link")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void link(@PathVariable long collectionId, InputStream input, Authentication authentication)
            throws IOException {
        duplicates.link(
                collectionId, body(input, LinkRequest.class), RequestActor.from(authentication));
    }

    // Bound even chunked requests before deserializing. Do not log rejected fingerprints.
    private <T> T body(InputStream input, Class<T> type) throws IOException {
        byte[] bytes = input.readNBytes(MAX_BODY_BYTES + 1);
        if (bytes.length > MAX_BODY_BYTES)
            throw new ResponseStatusException(HttpStatus.PAYLOAD_TOO_LARGE);
        try {
            T value =
                    json.readerFor(type)
                            .with(DeserializationFeature.FAIL_ON_TRAILING_TOKENS)
                            .without(DeserializationFeature.ACCEPT_FLOAT_AS_INT)
                            .readValue(bytes);
            if (value != null && validator.validate(value).isEmpty()) return value;
        } catch (JsonProcessingException malformed) {
            // Use the same response as for an invalid field.
        }
        throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
    }

    private record Window(long minute, int count) {}

    private static class LookupThrottled extends RuntimeException {}

    @ExceptionHandler(LookupThrottled.class)
    ResponseEntity<Void> throttled() {
        return ResponseEntity.status(429)
                .header("Retry-After", Long.toString(60 - Instant.now().getEpochSecond() % 60))
                .build();
    }

    private synchronized RequestActor lookupActor(Authentication authentication) {
        RequestActor actor = RequestActor.from(authentication);
        String key =
                actor.subject() == null ? "local:" + actor.email() : "platform:" + actor.subject();
        long now = Instant.now().getEpochSecond();
        long minute = now / 60;
        Window window = windows.get(key);
        int used = window == null || window.minute() != minute ? 0 : window.count();
        if (used >= 120) throw new LookupThrottled();
        windows.put(key, new Window(minute, used + 1));
        if (windows.size() > 1024) windows.pollFirstEntry();
        return actor;
    }
}

record SizeRequest(@NotEmpty @Size(max = 100) List<@NotNull @Positive Long> sizes) {}

record DuplicateFile(
        @NotBlank @Size(max = 64) String id,
        @Positive long sizeBytes,
        @NotNull @Pattern(regexp = "[0-9a-fA-F]{64}") String sha256) {}

record MatchRequest(
        @NotEmpty @Size(max = 100) List<@Valid @NotNull DuplicateFile> files,
        @PositiveOrZero int page) {}

record RecheckRequest(
        @NotEmpty @Size(max = 100) List<@NotBlank @Size(max = 36) String> assetIds,
        @PositiveOrZero int page) {}

record LinkRequest(
        @Positive long memoryId,
        @NotBlank @Size(max = 36) String assetId,
        @Positive long albumId,
        @Positive int assetCount) {}

record DuplicateCandidates(List<Long> sizes, boolean incomplete) {}

record DuplicatePage(List<DuplicateMatch> matches, boolean hasMore) {}

record DuplicateMatch(
        String id,
        long memoryId,
        String assetId,
        String title,
        Instant createdAt,
        Instant fileModifiedAt,
        Instant capturedAt,
        boolean captureTimeUnzoned,
        List<Long> albumIds,
        int assetCount,
        String previewUrl) {}
