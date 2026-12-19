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
            MemoryDates dates,
            Authentication auth) {
        return queries.photos(
                collectionId,
                albumId,
                personId,
                mediaType,
                cursor,
                size,
                dates.bounds(),
                RequestActor.from(auth));
    }

    @GetMapping("/face-reviews")
    ReviewPage reviews(
            @PathVariable long collectionId,
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "false") boolean pending,
            @RequestParam(required = false) String personId,
            @RequestParam(required = false) Long albumId,
            Authentication auth) {
        return queries.reviews(
                collectionId, page, pending, personId, albumId, RequestActor.from(auth));
    }

    @GetMapping("/face-tags")
    List<Face> tags(
            @PathVariable long collectionId, @RequestParam String assetId, Authentication auth) {
        return queries.tags(collectionId, assetId, RequestActor.from(auth));
    }

    @PutMapping("/people/{personId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void editGroup(
            @PathVariable long collectionId,
            @PathVariable String personId,
            @Valid @RequestBody GroupEdit edit,
            Authentication auth) {
        commands.editGroup(collectionId, personId, edit, RequestActor.from(auth));
    }

    @PutMapping("/people/{personId}/suggestion")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void reviewSuggestion(
            @PathVariable long collectionId,
            @PathVariable String personId,
            @Valid @RequestBody SuggestionReview review,
            Authentication auth) {
        commands.reviewSuggestion(collectionId, personId, review, RequestActor.from(auth));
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

    @GetMapping("/faces/{faceId}/pair")
    ReviewPage pairChoices(
            @PathVariable long collectionId,
            @PathVariable String faceId,
            @RequestParam(defaultValue = "0") int page,
            Authentication auth) {
        return queries.pairChoices(collectionId, faceId, page, RequestActor.from(auth));
    }

    @PutMapping("/faces/{faceId}/pair")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void pair(
            @PathVariable long collectionId,
            @PathVariable String faceId,
            @Valid @RequestBody FacePair pair,
            Authentication auth) {
        commands.pair(collectionId, faceId, pair, RequestActor.from(auth));
    }
}

record FacePair(
        @NotNull @PositiveOrZero Long revision,
        @NotNull @PositiveOrZero Long groupRevision,
        @NotBlank @Size(max = 36) String otherFaceId,
        @NotNull @PositiveOrZero Long otherRevision) {}

record GroupEdit(
        @NotNull @PositiveOrZero Long revision,
        @Size(max = 36) String personId,
        @Size(max = 100) String name) {}

record SuggestionReview(
        @NotNull @PositiveOrZero Long revision,
        @NotBlank @Size(max = 36) String targetId,
        @NotNull Boolean accept) {}

record GroupSuggestion(String personId, String targetId, double score) {}

record FaceDecision(
        @NotNull @PositiveOrZero Long revision,
        @NotNull Action action,
        @PositiveOrZero Long groupRevision,
        @Size(max = 36) String personId,
        @Size(max = 100) String name) {
    enum Action {
        CONFIRM,
        NAME,
        DISMISS
    }
}

record Photo(
        String assetId, long memoryId, String previewUrl, float x, float y, float w, float h) {}

record Person(
        String id, String name, long count, Photo portrait, String category, boolean placeholder) {}

record Category(String id, String name, long count, String category) {}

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
        String category,
        boolean hasFace,
        List<Person> candidates) {}

record People(
        boolean enabled,
        long generation,
        long revision,
        List<Person> people,
        List<Category> categories,
        List<GroupSuggestion> suggestions,
        long pending,
        long reviewCount,
        long queued,
        long failed,
        long completed) {}

record ReviewPage(long generation, long revision, List<Face> items, boolean hasMore, long total) {}

class StaleFaceException extends RuntimeException {}

class InvalidFaceRequest extends RuntimeException {}

class FaceNotFound extends RuntimeException {}
