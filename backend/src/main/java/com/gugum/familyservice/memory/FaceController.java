package com.gugum.familyservice.memory;

import com.gugum.familyservice.collection.RequestActor;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.PositiveOrZero;
import jakarta.validation.constraints.Size;
import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/collections/{collectionId}")
class FaceController {
    private final FaceQueries queries;
    private final FaceCommands commands;

    FaceController(FaceQueries queries, FaceCommands commands) {
        this.queries = queries;
        this.commands = commands;
    }

    // Return these responses directly. sendError would dispatch to /error,
    // where a second security check can mask a valid user's stale revision.
    @ExceptionHandler(StaleFaceException.class)
    ResponseEntity<Void> stale() {
        return ResponseEntity.status(HttpStatus.CONFLICT).build();
    }

    @ExceptionHandler(FaceNotFound.class)
    ResponseEntity<Void> missing() {
        return ResponseEntity.notFound().build();
    }

    @ExceptionHandler(InvalidFaceRequest.class)
    ResponseEntity<Void> invalid() {
        return ResponseEntity.badRequest().build();
    }

    @GetMapping("/people")
    People people(
            @PathVariable long collectionId,
            @RequestParam(required = false) Long albumId,
            Authentication auth) {
        return queries.people(collectionId, albumId, RequestActor.from(auth));
    }

    @GetMapping(value = "/memories/previews", params = "personId")
    MemoryPreviewChunkResponse photos(
            @PathVariable long collectionId,
            @RequestParam String personId,
            @RequestParam(required = false) Long albumId,
            @RequestParam(defaultValue = "ALL") MemoryPreviewMediaType mediaType,
            @RequestParam(required = false) String cursor,
            @RequestParam(defaultValue = "36") int size,
            Authentication auth) {
        return queries.photos(
                collectionId, albumId, personId, mediaType, cursor, size, RequestActor.from(auth));
    }

    @GetMapping("/face-scan-candidates")
    FacePage<Candidate> candidates(
            @PathVariable long collectionId,
            @RequestParam(defaultValue = "0") int page,
            Authentication auth) {
        return queries.candidates(collectionId, page, RequestActor.from(auth));
    }

    @GetMapping("/face-reviews")
    ReviewPage reviews(
            @PathVariable long collectionId,
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(required = false) String personId,
            @RequestParam(required = false) Long albumId,
            Authentication auth) {
        return queries.reviews(collectionId, page, personId, albumId, RequestActor.from(auth));
    }

    @GetMapping("/face-tags")
    List<? extends SubjectTag> tags(
            @PathVariable long collectionId, @RequestParam String assetId, Authentication auth) {
        return queries.tags(collectionId, assetId, RequestActor.from(auth));
    }

    @PostMapping("/face-scans")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void queue(
            @PathVariable long collectionId,
            @Valid @RequestBody ScanSelection selection,
            Authentication auth) {
        commands.queue(collectionId, selection, RequestActor.from(auth));
    }

    @PutMapping("/faces/{faceId}/decision")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void decide(
            @PathVariable long collectionId,
            @PathVariable String faceId,
            @Valid @RequestBody FaceDecision decision,
            Authentication auth) {
        commands.decide(collectionId, faceId, decision, RequestActor.from(auth));
    }

    @DeleteMapping("/face-scans/assets/{assetId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void exclude(
            @PathVariable long collectionId, @PathVariable String assetId, Authentication auth) {
        commands.exclude(collectionId, assetId, RequestActor.from(auth));
    }

    @DeleteMapping("/people/{personId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void forget(
            @PathVariable long collectionId, @PathVariable String personId, Authentication auth) {
        commands.forget(collectionId, personId, RequestActor.from(auth));
    }

    @DeleteMapping("/face-recognition")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void disable(@PathVariable long collectionId, Authentication auth) {
        commands.disable(collectionId, RequestActor.from(auth));
    }
}

record ScanSelection(
        @NotNull @PositiveOrZero Long generation,
        boolean enable,
        boolean detectPeopleAndAnimals,
        @NotNull @Size(min = 1, max = 100) List<@NotNull @Valid SelectedPhoto> assets) {}

record SelectedPhoto(
        @NotBlank @Size(max = 36) String assetId,
        @NotNull @PositiveOrZero Long revision,
        boolean includeExcluded,
        boolean rescan,
        @PositiveOrZero Long resultRevision) {}

record FaceDecision(
        @NotNull @PositiveOrZero Long revision,
        @NotNull Action action,
        @Size(max = 36) String personId,
        @Size(max = 100) String name) {
    enum Action {
        CONFIRM,
        NAME,
        REJECT,
        UNLINK,
        DISMISS
    }
}

record Photo(
        String assetId, long memoryId, String previewUrl, float x, float y, float w, float h) {}

record Person(String id, String name, long count, Photo portrait, String category) {}

record Category(String id, String name, long count, String category) {}

sealed interface SubjectTag permits Face, SharedTag {}

record SharedName(String id, String name) {}

record SharedTag(String id, String category, SharedName person) implements SubjectTag {}

record RankedCandidate(Person person, String level, int rank) {}

record Face(
        String id,
        long revision,
        String assetId,
        long memoryId,
        String previewUrl,
        float x,
        float y,
        float w,
        float h,
        Person person,
        Person suggestion,
        String category,
        boolean hasFace,
        String level,
        List<RankedCandidate> candidates)
        implements SubjectTag {}

record People(
        boolean enabled,
        long generation,
        long revision,
        List<Person> people,
        List<Category> categories,
        long pending,
        long queued,
        long failed,
        long completed) {}

record Candidate(
        String assetId,
        long memoryId,
        String previewUrl,
        long revision,
        String status,
        long resultRevision) {}

record FacePage<T>(long generation, List<T> items, boolean hasMore) {}

record ReviewPage(long generation, List<Face> items, boolean hasMore, long total) {}

class StaleFaceException extends RuntimeException {}

class InvalidFaceRequest extends RuntimeException {}

class FaceNotFound extends RuntimeException {}
