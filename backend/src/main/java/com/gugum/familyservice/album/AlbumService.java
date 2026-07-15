package com.gugum.familyservice.album;

import com.gugum.familyservice.collection.CollectionAccessService;
import com.gugum.familyservice.collection.RequestActor;
import java.time.Instant;
import java.util.List;
import java.util.Set;
import org.springframework.stereotype.Service;

@Service
public class AlbumService {
    /** Public API identifier for the system album "Спогади без альбому". */
    public static final long NO_ALBUM_ID = 0L;
    public static final String NO_ALBUM_NAME = "Спогади без альбому";
    private final AlbumRepository albums;
    private final CollectionAccessService access;
    public AlbumService(AlbumRepository albums, CollectionAccessService access) { this.albums = albums; this.access = access; }
    public List<AlbumResponse> list(Long collectionId, RequestActor actor) { access.requireView(collectionId, actor); return albums.findAllByCollectionIdOrderByCreatedAtDesc(collectionId).stream().map(this::response).toList(); }
    public AlbumResponse create(Long collectionId, String name, String description, RequestActor actor) { access.requireContribute(collectionId, actor); return response(albums.save(new Album(collectionId, name, description, actor.email()))); }
    public Album createNoAlbum(Long collectionId, String createdByEmail) { return albums.save(new Album(collectionId, NO_ALBUM_NAME, null, createdByEmail, true)); }
    public Long requireInCollection(Long collectionId, Long albumId, RequestActor actor) { if (albumId == null) throw new AlbumRequiredException(); access.requireContribute(collectionId, actor); Album album = albumId == NO_ALBUM_ID ? noAlbum(collectionId) : albums.findById(albumId).orElseThrow(AlbumNotFoundException::new); if (!collectionId.equals(album.getCollectionId())) throw new AlbumNotFoundException(); return album.getId(); }
    public Long externalId(Long collectionId, Long albumId) { return noAlbum(collectionId).getId().equals(albumId) ? NO_ALBUM_ID : albumId; }
    public List<Long> externalIds(Long collectionId, Set<Long> albumIds) { return albumIds.stream().map(albumId -> externalId(collectionId, albumId)).sorted().toList(); }
    public Long noAlbumId(Long collectionId) { return noAlbum(collectionId).getId(); }
    private Album noAlbum(Long collectionId) { return albums.findFirstByCollectionIdAndNoAlbumTrueOrderByIdAsc(collectionId).orElseThrow(AlbumNotFoundException::new); }
    private AlbumResponse response(Album album) { return new AlbumResponse(album.isNoAlbum() ? NO_ALBUM_ID : album.getId(), album.getName(), album.getDescription(), album.isNoAlbum(), album.getCreatedByEmail(), album.getCreatedAt()); }
    public record AlbumResponse(Long id, String name, String description, boolean noAlbum, String createdByEmail, Instant createdAt) { }
    public static class AlbumNotFoundException extends RuntimeException { }
    public static class AlbumRequiredException extends RuntimeException { }
}
