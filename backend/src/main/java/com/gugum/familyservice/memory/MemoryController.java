package com.gugum.familyservice.memory;

import com.gugum.familyservice.collection.RequestActor;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Positive;
import jakarta.validation.constraints.Size;
import java.time.Instant;
import java.util.List;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.servlet.mvc.method.annotation.StreamingResponseBody;

@RestController
@RequestMapping("/api/collections/{collectionId}/memories")
public class MemoryController {

    private final MemoryService memoryService;

    public MemoryController(MemoryService memoryService) {
        this.memoryService = memoryService;
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public MemoryResponse createMemory(
            @PathVariable Long collectionId,
            @Valid @RequestBody MemoryRequest request,
            Authentication authentication) {
        return memoryService.create(
                collectionId,
                request.albumId(),
                request.title(),
                request.description(),
                RequestActor.from(authentication));
    }

    @GetMapping
    public List<MemoryResponse> listMemories(
            @PathVariable Long collectionId, Authentication authentication) {
        return memoryService.list(collectionId, RequestActor.from(authentication));
    }

    @PostMapping("/uploads")
    @ResponseStatus(HttpStatus.CREATED)
    public InitialUploadResponse initiateMemoryUpload(
            @PathVariable Long collectionId,
            @Valid @RequestBody InitialUploadRequest request,
            Authentication authentication) {
        return memoryService.initiateMemoryUpload(
                collectionId, request, RequestActor.from(authentication));
    }

    @GetMapping("/date-bounds")
    public MemoryDates.CalendarRange dateBounds(
            @PathVariable Long collectionId,
            @RequestParam(required = false) String zone,
            Authentication authentication) {
        return memoryService.dateBounds(
                collectionId, MemoryDates.viewerZone(zone), RequestActor.from(authentication));
    }

    @GetMapping("/latest")
    public List<MemoryResponse> latestMemories(
            @PathVariable Long collectionId,
            @RequestParam(required = false) Long albumId,
            MemoryDates dates,
            Authentication authentication) {
        return memoryService.latest(
                collectionId, albumId, dates.bounds(), RequestActor.from(authentication));
    }

    @GetMapping("/{memoryId}")
    public MemoryResponse memory(
            @PathVariable Long collectionId,
            @PathVariable Long memoryId,
            @RequestParam(required = false) String assetId,
            Authentication authentication) {
        return memoryService.get(
                collectionId, memoryId, assetId, RequestActor.from(authentication));
    }

    @GetMapping("/previews")
    public MemoryPreviewChunkResponse previewMemories(
            @PathVariable Long collectionId,
            @RequestParam(required = false) Long albumId,
            @RequestParam(defaultValue = "ALL") MemoryPreviewMediaType mediaType,
            @RequestParam(required = false) String cursor,
            @RequestParam(defaultValue = "36") int size,
            MemoryDates dates,
            Authentication authentication) {
        return memoryService.previews(
                collectionId,
                albumId,
                mediaType,
                cursor,
                size,
                dates.bounds(),
                RequestActor.from(authentication));
    }

    @GetMapping("/selection")
    public List<Long> albumMemorySelection(
            @PathVariable Long collectionId,
            @RequestParam(required = false) Long albumId,
            MemoryDates dates,
            Authentication authentication) {
        return memoryService.selectionIds(
                collectionId, albumId, dates.bounds(), RequestActor.from(authentication));
    }

    @GetMapping(
            value = "/deleted",
            params = {"!page", "!size"})
    public List<DeletedMemoryResponse> listDeletedMemories(
            @PathVariable Long collectionId, Authentication authentication) {
        return memoryService.listDeleted(collectionId, RequestActor.from(authentication));
    }

    @GetMapping("/deleted")
    public DeletedMemoryPage deletedPage(
            @PathVariable Long collectionId,
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "24") int size,
            Authentication authentication) {
        return memoryService.deletedPage(
                collectionId, page, size, RequestActor.from(authentication));
    }

    @GetMapping("/deleted/selection")
    public List<DeletedMemorySelection> deletedSelection(
            @PathVariable Long collectionId, Authentication authentication) {
        return memoryService.deletedSelection(collectionId, RequestActor.from(authentication));
    }

    @PostMapping("/deleted/{memoryId}/restore")
    public MemoryResponse restoreMemory(
            @PathVariable Long collectionId,
            @PathVariable Long memoryId,
            @RequestParam(required = false) Instant expectedDeletedAt,
            Authentication authentication) {
        return memoryService.restore(
                collectionId, memoryId, expectedDeletedAt, RequestActor.from(authentication));
    }

    @DeleteMapping("/deleted/{memoryId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void permanentlyDeleteMemory(
            @PathVariable Long collectionId,
            @PathVariable Long memoryId,
            @RequestParam(required = false) Instant expectedDeletedAt,
            Authentication authentication) {
        memoryService.permanentlyDelete(
                collectionId, memoryId, expectedDeletedAt, RequestActor.from(authentication));
    }

    @PatchMapping("/{memoryId}")
    public MemoryResponse updateMemory(
            @PathVariable Long collectionId,
            @PathVariable Long memoryId,
            @Valid @RequestBody UpdateMemoryRequest request,
            Authentication authentication) {
        return memoryService.update(
                collectionId,
                memoryId,
                request.title(),
                request.description(),
                RequestActor.from(authentication));
    }

    @PostMapping("/{memoryId}/album-memberships")
    public MemoryResponse updateAlbumMembership(
            @PathVariable Long collectionId,
            @PathVariable Long memoryId,
            @Valid @RequestBody AlbumMembershipRequest request,
            Authentication authentication) {
        return memoryService.updateAlbumMembership(
                collectionId,
                memoryId,
                request.targetAlbumId(),
                request.operation(),
                RequestActor.from(authentication));
    }

    @PostMapping("/{memoryId}/assets")
    @ResponseStatus(HttpStatus.CREATED)
    public UploadUrlResponse initiateUpload(
            @PathVariable Long collectionId,
            @PathVariable Long memoryId,
            @Valid @RequestBody UploadRequest request,
            Authentication authentication) {
        return memoryService.initiateUpload(
                collectionId,
                memoryId,
                request.filename(),
                request.contentType(),
                request.sizeBytes(),
                RequestActor.from(authentication));
    }

    @PostMapping("/{memoryId}/assets/{assetId}/complete")
    public MemoryAssetResponse completeUpload(
            @PathVariable Long collectionId,
            @PathVariable Long memoryId,
            @PathVariable String assetId,
            Authentication authentication) {
        return memoryService.completeUpload(
                collectionId, memoryId, assetId, RequestActor.from(authentication));
    }

    @org.springframework.web.bind.annotation.PutMapping("/{memoryId}/assets/{assetId}/upload")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void upload(
            @PathVariable Long collectionId,
            @PathVariable Long memoryId,
            @PathVariable String assetId,
            jakarta.servlet.http.HttpServletRequest request,
            Authentication authentication)
            throws java.io.IOException {
        long contentLength =
                request.getHeader("Transfer-Encoding") == null
                        ? request.getContentLengthLong()
                        : -1;
        memoryService.upload(
                collectionId,
                memoryId,
                assetId,
                contentLength,
                request.getInputStream(),
                RequestActor.from(authentication));
    }

    @GetMapping("/{memoryId}/assets/{assetId}/download-url")
    public DownloadUrlResponse downloadUrl(
            @PathVariable Long collectionId,
            @PathVariable Long memoryId,
            @PathVariable String assetId,
            Authentication authentication) {
        return memoryService.downloadUrl(
                collectionId, memoryId, assetId, RequestActor.from(authentication));
    }

    @PostMapping(value = "/download-archive", produces = "application/zip")
    public ResponseEntity<StreamingResponseBody> downloadArchive(
            @PathVariable Long collectionId,
            @Valid @RequestBody DownloadArchiveRequest request,
            Authentication authentication) {
        List<MemoryService.ArchiveAsset> assets =
                memoryService.archiveAssets(
                        collectionId, request.memoryIds(), RequestActor.from(authentication));
        return ResponseEntity.ok()
                .header(
                        HttpHeaders.CONTENT_DISPOSITION,
                        "attachment; filename=\"gugum-memories.zip\"")
                .contentType(MediaType.parseMediaType("application/zip"))
                .body(output -> memoryService.writeArchive(assets, output));
    }

    @PostMapping("/trash")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void trashMemories(
            @PathVariable Long collectionId,
            @Valid @RequestBody TrashMemoriesRequest request,
            Authentication authentication) {
        memoryService.trash(collectionId, request.memoryIds(), RequestActor.from(authentication));
    }

    @DeleteMapping("/{memoryId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void deleteMemory(
            @PathVariable Long collectionId,
            @PathVariable Long memoryId,
            Authentication authentication) {
        memoryService.delete(collectionId, memoryId, RequestActor.from(authentication));
    }
}

record MemoryRequest(
        @NotBlank @Size(max = 255) String title,
        @Size(max = 4000) String description,
        @NotNull Long albumId) {}

record UpdateMemoryRequest(
        @NotBlank @Size(max = 255) String title, @Size(max = 4000) String description) {}

record AlbumMembershipRequest(
        @NotNull Long targetAlbumId, @NotNull AlbumMembershipOperation operation) {}

enum AlbumMembershipOperation {
    ADD,
    MOVE,
    REMOVE_FROM_ALBUM
}

record UploadRequest(
        @NotBlank @Size(max = 512) String filename,
        @NotBlank @Size(max = 255) String contentType,
        @jakarta.validation.constraints.Positive long sizeBytes) {}

record InitialUploadRequest(
        @NotBlank @Size(max = 255) String title,
        @Size(max = 4000) String description,
        @NotNull Long albumId,
        @NotBlank @Size(max = 512) String filename,
        @NotBlank @Size(max = 255) String contentType,
        @Positive long sizeBytes) {}

record InitialUploadResponse(Long memoryId, String assetId) {}

record MemoryResponse(
        Long id,
        List<Long> albumIds,
        String title,
        String description,
        String createdByEmail,
        Instant createdAt,
        Instant capturedAt,
        boolean captureTimeUnzoned,
        List<MemoryAssetResponse> assets) {}

record DeletedMemorySelection(Long id, Instant deletedAt) {}

record DeletedMemoryPage(
        List<DeletedMemoryResponse> items, int page, int size, long totalItems, boolean hasMore) {}

record DeletedMemoryResponse(
        Long id,
        List<Long> albumIds,
        String title,
        String description,
        String createdByEmail,
        Instant createdAt,
        Instant capturedAt,
        boolean captureTimeUnzoned,
        String deletedByEmail,
        Instant deletedAt,
        Instant purgeAt,
        List<MemoryAssetResponse> assets) {}

record MemoryAssetResponse(
        String id,
        String filename,
        String contentType,
        long sizeBytes,
        MemoryAssetStatus status,
        String viewUrl,
        String downloadUrl,
        String previewUrl,
        PreviewStatus previewStatus,
        Instant viewUrlExpiresAt,
        Instant previewUrlExpiresAt,
        @com.fasterxml.jackson.annotation.JsonUnwrapped CaptureMetadata metadata) {}

record MemoryPreviewItemResponse(MemoryResponse memory, String assetId) {}

record MemoryPreviewChunkResponse(
        List<MemoryPreviewItemResponse> items,
        String nextCursor,
        boolean hasMore,
        long totalItems) {}

enum MemoryPreviewMediaType {
    ALL,
    IMAGE,
    VIDEO
}

record UploadUrlResponse(String assetId, String uploadUrl, String method, Instant expiresAt) {}

record DownloadUrlResponse(String downloadUrl, Instant expiresAt) {}

record DownloadArchiveRequest(@NotNull @Size(min = 1) List<Long> memoryIds) {}

record TrashMemoriesRequest(
        @NotNull @Size(min = 1, max = 100) List<@NotNull @Positive Long> memoryIds) {}
