package com.gugum.familyservice.album;

import com.gugum.familyservice.collection.CollectionAccessService;
import com.gugum.familyservice.collection.RequestActor;
import com.gugum.familyservice.media.MediaStorage;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Service;

@Service
public class AlbumService {
    /** Public API identifier for the system album "Спогади без альбому". */
    public static final long NO_ALBUM_ID = 0L;

    public static final String NO_ALBUM_NAME = "Спогади без альбому";
    private final AlbumRepository albums;
    private final CollectionAccessService access;
    private final MediaStorage mediaStorage;
    private final int urlExpirySeconds;

    @org.springframework.beans.factory.annotation.Autowired
    public AlbumService(
            AlbumRepository albums,
            CollectionAccessService access,
            MediaStorage mediaStorage,
            @org.springframework.beans.factory.annotation.Value(
                            "${app.media.url-expiry-seconds:900}")
                    int urlExpirySeconds) {
        this.albums = albums;
        this.access = access;
        this.mediaStorage = mediaStorage;
        this.urlExpirySeconds = Math.max(1, urlExpirySeconds);
    }

    AlbumService(
            AlbumRepository albums, CollectionAccessService access, MediaStorage mediaStorage) {
        this(albums, access, mediaStorage, 900);
    }

    public List<AlbumResponse> list(Long collectionId, RequestActor actor) {
        access.requireView(collectionId, actor);
        return albums.findAllByCollectionIdOrderByCreatedAtDesc(collectionId).stream()
                .map(this::response)
                .toList();
    }

    public AlbumSummaryPageResponse listSummaries(
            Long collectionId, int page, int size, RequestActor actor) {
        access.requireView(collectionId, actor);
        Page<AlbumRepository.AlbumSummaryProjection> summaryPage =
                albums.findSummaryPageByCollectionId(collectionId, PageRequest.of(page, size));
        List<Long> albumIds =
                summaryPage.getContent().stream()
                        .map(AlbumRepository.AlbumSummaryProjection::getId)
                        .toList();
        Map<Long, List<AlbumPreviewDescriptor>> previews = new LinkedHashMap<>();
        if (!albumIds.isEmpty()) {
            for (AlbumRepository.AlbumPreviewProjection preview :
                    albums.findReadyPreviewsForAlbumIds(albumIds)) {
                previews.computeIfAbsent(
                                preview.getAlbumId(), ignored -> new java.util.ArrayList<>())
                        .add(
                                new AlbumPreviewDescriptor(
                                        preview.getMemoryId(),
                                        preview.getId(),
                                        preview.getContentType(),
                                        preview.getPreviewObjectKey() == null
                                                ? null
                                                : mediaStorage.createViewUrl(
                                                        preview.getPreviewObjectKey()),
                                        preview.getPreviewObjectKey() == null
                                                ? null
                                                : Instant.now().plusSeconds(urlExpirySeconds)));
            }
        }
        List<AlbumSummaryResponse> items =
                summaryPage.getContent().stream()
                        .map(
                                album ->
                                        new AlbumSummaryResponse(
                                                album.getNoAlbum() ? NO_ALBUM_ID : album.getId(),
                                                album.getName(),
                                                album.getDescription(),
                                                album.getNoAlbum(),
                                                album.getCreatedByEmail(),
                                                album.getCreatedAt(),
                                                album.getActiveMemoryCount(),
                                                previews.getOrDefault(album.getId(), List.of())))
                        .toList();
        return new AlbumSummaryPageResponse(
                items, page, size, summaryPage.getTotalElements(), summaryPage.hasNext());
    }

    public AlbumResponse create(
            Long collectionId, String name, String description, RequestActor actor) {
        if (access.requireContribute(collectionId, actor).isPhone())
            throw new org.springframework.security.access.AccessDeniedException(
                    "Use folder assignment");
        return response(albums.save(new Album(collectionId, name, description, actor.email())));
    }

    public Album createNoAlbum(Long collectionId, String createdByEmail) {
        return albums.save(new Album(collectionId, NO_ALBUM_NAME, null, createdByEmail, true));
    }

    public Long requireInCollection(Long collectionId, Long albumId, RequestActor actor) {
        if (albumId == null) throw new AlbumRequiredException();
        access.requireContribute(collectionId, actor);
        Album album =
                albumId == NO_ALBUM_ID
                        ? noAlbum(collectionId)
                        : albums.findById(albumId).orElseThrow(AlbumNotFoundException::new);
        if (!collectionId.equals(album.getCollectionId())) throw new AlbumNotFoundException();
        return album.getId();
    }

    public Long externalId(Long collectionId, Long albumId) {
        return noAlbum(collectionId).getId().equals(albumId) ? NO_ALBUM_ID : albumId;
    }

    public List<Long> externalIds(Long collectionId, Set<Long> albumIds) {
        return albumIds.stream()
                .map(albumId -> externalId(collectionId, albumId))
                .sorted()
                .toList();
    }

    public Long noAlbumId(Long collectionId) {
        return noAlbum(collectionId).getId();
    }

    private Album noAlbum(Long collectionId) {
        return albums.findFirstByCollectionIdAndNoAlbumTrueOrderByIdAsc(collectionId)
                .orElseThrow(AlbumNotFoundException::new);
    }

    private AlbumResponse response(Album album) {
        return new AlbumResponse(
                album.isNoAlbum() ? NO_ALBUM_ID : album.getId(),
                album.getName(),
                album.getDescription(),
                album.isNoAlbum(),
                album.getCreatedByEmail(),
                album.getCreatedAt());
    }

    public record AlbumResponse(
            Long id,
            String name,
            String description,
            boolean noAlbum,
            String createdByEmail,
            Instant createdAt) {}

    public record AlbumSummaryPageResponse(
            List<AlbumSummaryResponse> items,
            int page,
            int size,
            long totalItems,
            boolean hasMore) {}

    public record AlbumSummaryResponse(
            Long id,
            String name,
            String description,
            boolean noAlbum,
            String createdByEmail,
            Instant createdAt,
            long activeMemoryCount,
            List<AlbumPreviewDescriptor> previews) {}

    public record AlbumPreviewDescriptor(
            Long memoryId, String assetId, String contentType, String viewUrl, Instant expiresAt) {}

    public static class AlbumNotFoundException extends RuntimeException {}

    public static class AlbumRequiredException extends RuntimeException {}
}
