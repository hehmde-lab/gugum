package com.gugum.familyservice.album;

import com.gugum.familyservice.collection.RequestActor;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/collections/{collectionId}/albums")
public class AlbumController {
    private final AlbumService albums;
    public AlbumController(AlbumService albums) { this.albums = albums; }
    @GetMapping public List<AlbumService.AlbumResponse> list(@PathVariable Long collectionId, Authentication authentication) { return albums.list(collectionId, RequestActor.from(authentication)); }
    @PostMapping @ResponseStatus(HttpStatus.CREATED) public AlbumService.AlbumResponse create(@PathVariable Long collectionId, @Valid @RequestBody AlbumRequest request, Authentication authentication) { return albums.create(collectionId, request.name(), request.description(), RequestActor.from(authentication)); }
    record AlbumRequest(@NotBlank @Size(max = 255) String name, @Size(max = 1000) String description) { }
}
