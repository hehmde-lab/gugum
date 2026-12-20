package com.gugum.familyservice.album;

import com.gugum.familyservice.collection.CollectionAccessService;
import com.gugum.familyservice.collection.RequestActor;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.ResponseStatus;

@Service
class AlbumEditor {
    private final AlbumRepository albums;
    private final CollectionAccessService access;

    AlbumEditor(AlbumRepository albums, CollectionAccessService access) {
        this.albums = albums;
        this.access = access;
    }

    @Transactional
    public void edit(
            Long collectionId, Long albumId, String name, String coverAssetId, RequestActor actor) {
        Album album = requireEditable(collectionId, albumId, actor);
        if ((name == null) == (coverAssetId == null)) throw new InvalidEditException();
        if (name != null) {
            if (name.isBlank()) throw new InvalidEditException();
            album.rename(name.strip());
        } else {
            if (!albums.isCoverCandidate(collectionId, albumId, coverAssetId))
                throw new InvalidEditException();
            album.chooseCover(coverAssetId);
        }
    }

    @Transactional
    public void delete(Long collectionId, Long albumId, RequestActor actor) {
        Album album = requireEditable(collectionId, albumId, actor);
        if (albums.isAssigned(albumId))
            throw new org.springframework.web.server.ResponseStatusException(HttpStatus.CONFLICT);
        Long noAlbumId =
                albums.findFirstByCollectionIdAndNoAlbumTrueOrderByIdAsc(collectionId)
                        .orElseThrow(AlbumService.AlbumNotFoundException::new)
                        .getId();
        albums.lockMemberIds(collectionId, albumId);
        albums.reassignLastMemberships(albumId, noAlbumId);
        albums.removeMemberships(albumId);
        albums.delete(album);
    }

    private Album requireEditable(Long collectionId, Long albumId, RequestActor actor) {
        access.requireContribute(collectionId, actor);
        if (albumId == AlbumService.NO_ALBUM_ID) throw new AlbumService.AlbumNotFoundException();
        return albums.lockNamedAlbum(albumId, collectionId)
                .orElseThrow(AlbumService.AlbumNotFoundException::new);
    }

    @ResponseStatus(HttpStatus.BAD_REQUEST)
    static class InvalidEditException extends RuntimeException {}
}
