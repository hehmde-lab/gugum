package com.gugum.familyservice.album;

import com.gugum.familyservice.collection.RequestActor;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import java.util.List;
import org.springframework.http.HttpStatus;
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

@RestController
@RequestMapping("/api/collections/{collectionId}/albums")
public class AlbumController {
    private final AlbumService albums;
    private final AlbumEditor editor;

    public AlbumController(AlbumService albums, AlbumEditor editor) {
        this.albums = albums;
        this.editor = editor;
    }

    @PatchMapping("/{albumId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void edit(
            @PathVariable Long collectionId,
            @PathVariable Long albumId,
            @Valid @RequestBody AlbumEdit request,
            Authentication authentication) {
        editor.edit(
                collectionId,
                albumId,
                request.name(),
                request.coverAssetId(),
                RequestActor.from(authentication));
    }

    @DeleteMapping("/{albumId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void delete(
            @PathVariable Long collectionId,
            @PathVariable Long albumId,
            Authentication authentication) {
        editor.delete(collectionId, albumId, RequestActor.from(authentication));
    }

    record AlbumEdit(@Size(max = 255) String name, @Size(max = 36) String coverAssetId) {}

    @GetMapping
    public List<AlbumService.AlbumResponse> list(
            @PathVariable Long collectionId, Authentication authentication) {
        return albums.list(collectionId, RequestActor.from(authentication));
    }

    @GetMapping("/summaries")
    public AlbumService.AlbumSummaryPageResponse summaries(
            @PathVariable Long collectionId,
            @RequestParam(defaultValue = "0") @jakarta.validation.constraints.PositiveOrZero
                    int page,
            @RequestParam(defaultValue = "4")
                    @jakarta.validation.constraints.Min(1)
                    @jakarta.validation.constraints.Max(4)
                    int size,
            Authentication authentication) {
        return albums.listSummaries(collectionId, page, size, RequestActor.from(authentication));
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public AlbumService.AlbumResponse create(
            @PathVariable Long collectionId,
            @Valid @RequestBody AlbumRequest request,
            Authentication authentication) {
        return albums.create(
                collectionId,
                request.name(),
                request.description(),
                RequestActor.from(authentication));
    }

    record AlbumRequest(
            @NotBlank @Size(max = 255) String name, @Size(max = 1000) String description) {}
}
