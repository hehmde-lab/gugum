package com.gugum.familyservice.memory;

import com.gugum.familyservice.collection.RequestActor;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import java.io.IOException;
import java.util.UUID;
import org.springframework.context.annotation.Profile;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

@RestController
@Profile("platform")
@RequestMapping("/api/me/sync")
class SyncController {
    private final SyncAssignments assignments;
    private final SyncUploads uploads;

    SyncController(SyncAssignments assignments, SyncUploads uploads) {
        this.assignments = assignments;
        this.uploads = uploads;
    }

    @GetMapping
    SyncAssignments.State state(Authentication auth) {
        return assignments.state(RequestActor.from(auth));
    }

    @PostMapping("/installations")
    SyncAssignments.Device register(
            Authentication auth, @Valid @RequestBody SyncAssignments.Device device) {
        return assignments.register(RequestActor.from(auth), device);
    }

    @PostMapping("/assignments")
    SyncAssignments.Assignment create(
            Authentication auth, @Valid @RequestBody SyncAssignments.Mapping mapping) {
        return assignments.create(RequestActor.from(auth), mapping);
    }

    @PatchMapping("/assignments/{id}")
    SyncAssignments.Assignment change(
            Authentication auth,
            @PathVariable UUID id,
            @Valid @RequestBody SyncAssignments.Change change) {
        return assignments.change(RequestActor.from(auth), id, change);
    }

    @DeleteMapping("/assignments/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void disconnect(Authentication auth, @PathVariable UUID id, @RequestParam long revision) {
        assignments.disconnect(RequestActor.from(auth), id, revision);
    }

    @DeleteMapping("/installations/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void forget(Authentication auth, @PathVariable UUID id) {
        assignments.forget(RequestActor.from(auth), id);
    }

    @PostMapping("/assignments/{id}/uploads")
    SyncUploads.Receipt start(
            Authentication auth,
            @PathVariable UUID id,
            @Valid @RequestBody SyncUploads.Upload upload) {
        return uploads.start(RequestActor.from(auth), id, upload);
    }

    @PutMapping("/assignments/{id}/uploads/{requestId}")
    SyncUploads.Receipt put(
            Authentication auth,
            @PathVariable UUID id,
            @PathVariable UUID requestId,
            HttpServletRequest request)
            throws IOException {
        return uploads.put(
                RequestActor.from(auth),
                id,
                requestId,
                request.getContentLengthLong(),
                request.getInputStream());
    }
}
