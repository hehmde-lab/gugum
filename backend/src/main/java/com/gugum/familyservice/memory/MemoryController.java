package com.gugum.familyservice.memory;

import java.util.List;
import java.time.Instant;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.bind.annotation.PathVariable;
import com.gugum.familyservice.collection.RequestActor;

@RestController
@RequestMapping("/api/collections/{collectionId}/memories")
public class MemoryController {

    private final MemoryService memoryService;

    public MemoryController(MemoryService memoryService) {
        this.memoryService = memoryService;
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public MemoryResponse createMemory(@PathVariable Long collectionId, @Valid @RequestBody MemoryRequest request,
            Authentication authentication) {
        return memoryService.create(collectionId, request.albumId(), request.title(), request.description(), RequestActor.from(authentication));
    }

    @GetMapping
    public List<MemoryResponse> listMemories(@PathVariable Long collectionId, Authentication authentication) {
        return memoryService.list(collectionId, RequestActor.from(authentication));
    }

    @PatchMapping("/{memoryId}")
    public MemoryResponse updateMemory(@PathVariable Long collectionId, @PathVariable Long memoryId,
            @Valid @RequestBody UpdateMemoryRequest request, Authentication authentication) {
        return memoryService.update(collectionId, memoryId, request.title(), request.description(), RequestActor.from(authentication));
    }

    @PostMapping("/{memoryId}/assets")
    @ResponseStatus(HttpStatus.CREATED)
    public UploadUrlResponse initiateUpload(@PathVariable Long collectionId, @PathVariable Long memoryId,
            @Valid @RequestBody UploadRequest request, Authentication authentication) {
        return memoryService.initiateUpload(collectionId, memoryId, request.filename(), request.contentType(), request.sizeBytes(),
                RequestActor.from(authentication));
    }

    @PostMapping("/{memoryId}/assets/{assetId}/complete")
    public MemoryAssetResponse completeUpload(@PathVariable Long collectionId, @PathVariable Long memoryId,
            @PathVariable String assetId, Authentication authentication) {
        return memoryService.completeUpload(collectionId, memoryId, assetId, RequestActor.from(authentication));
    }

    @GetMapping("/{memoryId}/assets/{assetId}/download-url")
    public DownloadUrlResponse downloadUrl(@PathVariable Long collectionId, @PathVariable Long memoryId,
            @PathVariable String assetId, Authentication authentication) {
        return memoryService.downloadUrl(collectionId, memoryId, assetId, RequestActor.from(authentication));
    }

    @DeleteMapping("/{memoryId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void deleteMemory(@PathVariable Long collectionId, @PathVariable Long memoryId, Authentication authentication) {
        memoryService.delete(collectionId, memoryId, RequestActor.from(authentication));
    }
}

record MemoryRequest(@NotBlank @Size(max = 255) String title, @Size(max = 4000) String description, @NotNull Long albumId) {
}

record UpdateMemoryRequest(@NotBlank @Size(max = 255) String title, @Size(max = 4000) String description) {
}

record UploadRequest(@NotBlank @Size(max = 512) String filename, @NotBlank @Size(max = 255) String contentType,
                     @jakarta.validation.constraints.Positive long sizeBytes) { }

record MemoryResponse(Long id, Long albumId, String title, String description, String createdByEmail, Instant createdAt,
                      List<MemoryAssetResponse> assets) { }

record MemoryAssetResponse(String id, String filename, String contentType, long sizeBytes,
                           MemoryAssetStatus status, String viewUrl, String downloadUrl) { }

record UploadUrlResponse(String assetId, String uploadUrl, String method, Instant expiresAt) { }

record DownloadUrlResponse(String downloadUrl, Instant expiresAt) { }
