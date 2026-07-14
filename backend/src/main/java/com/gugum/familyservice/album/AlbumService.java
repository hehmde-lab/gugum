package com.gugum.familyservice.album;

import com.gugum.familyservice.collection.CollectionAccessService;
import com.gugum.familyservice.collection.RequestActor;
import java.time.Instant;
import java.util.List;
import org.springframework.stereotype.Service;

@Service
public class AlbumService {
    private final AlbumRepository albums;
    private final CollectionAccessService access;
    public AlbumService(AlbumRepository albums, CollectionAccessService access) { this.albums = albums; this.access = access; }
    public List<AlbumResponse> list(Long collectionId, RequestActor actor) { access.requireView(collectionId, actor); return albums.findAllByCollectionIdOrderByCreatedAtDesc(collectionId).stream().map(this::response).toList(); }
    public AlbumResponse create(Long collectionId, String name, String description, RequestActor actor) { access.requireContribute(collectionId, actor); return response(albums.save(new Album(collectionId, name, description, actor.email()))); }
    public void requireInCollection(Long collectionId, Long albumId, RequestActor actor) { if (albumId == null) throw new AlbumRequiredException(); access.requireContribute(collectionId, actor); Album album = albums.findById(albumId).orElseThrow(AlbumNotFoundException::new); if (!collectionId.equals(album.getCollectionId())) throw new AlbumNotFoundException(); }
    private AlbumResponse response(Album album) { return new AlbumResponse(album.getId(), album.getName(), album.getDescription(), album.getCreatedByEmail(), album.getCreatedAt()); }
    public record AlbumResponse(Long id, String name, String description, String createdByEmail, Instant createdAt) { }
    public static class AlbumNotFoundException extends RuntimeException { }
    public static class AlbumRequiredException extends RuntimeException { }
}
