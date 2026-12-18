package com.gugum.familyservice.album;

import static com.gugum.familyservice.memory.MemoryRepository.BROWSEABLE_MEMORY;

import java.util.List;
import java.util.Optional;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface AlbumRepository extends JpaRepository<Album, Long> {
    List<Album> findAllByCollectionIdOrderByCreatedAtDesc(Long collectionId);

    Optional<Album> findFirstByCollectionIdAndNoAlbumTrueOrderByIdAsc(Long collectionId);

    @Query(
            value =
                    """
            select album.id as id, album.collection_id as "collectionId", album.name as name,
                   album.description as description, album.is_no_album as "noAlbum",
                   album.created_by_email as "createdByEmail", album.created_at as "createdAt",
                   count(distinct memory.id) as "activeMemoryCount"
            from albums album
            left join memory_albums membership on membership.album_id = album.id
            left join memories memory on memory.id = membership.memory_id and memory.deleted_at is null
            """
                            + BROWSEABLE_MEMORY
                            + """
            where album.collection_id = :collectionId
            group by album.id, album.collection_id, album.name, album.description, album.is_no_album,
                     album.created_by_email, album.created_at
            order by count(distinct memory.id) desc, album.name asc, album.id asc
            """,
            countQuery = "select count(*) from albums where collection_id = :collectionId",
            nativeQuery = true)
    Page<AlbumSummaryProjection> findSummaryPageByCollectionId(
            @Param("collectionId") Long collectionId, Pageable pageable);

    @Query(
            value =
                    """
            select ranked.album_id as "albumId", ranked.id as id, ranked.memory_id as "memoryId",
                   ranked.content_type as "contentType", ranked.preview_small_object_key as "previewObjectKey"
            from (
                select membership.album_id, asset.id, asset.memory_id, asset.content_type, asset.preview_small_object_key,
                       row_number() over (
                           partition by membership.album_id
                           order by memory.created_at desc, memory.id desc, asset.created_at asc, asset.id asc
                       ) as preview_position
                from memory_albums membership
                join memories memory on memory.id = membership.memory_id and memory.deleted_at is null
                join memory_assets asset on asset.memory_id = memory.id and asset.status = 'READY'
                where membership.album_id in (:albumIds)
            ) ranked
            where ranked.preview_position <= 5
            order by ranked.album_id asc, ranked.preview_position asc
            """,
            nativeQuery = true)
    List<AlbumPreviewProjection> findReadyPreviewsForAlbumIds(
            @Param("albumIds") List<Long> albumIds);

    interface AlbumSummaryProjection {
        Long getId();

        Long getCollectionId();

        String getName();

        String getDescription();

        boolean getNoAlbum();

        String getCreatedByEmail();

        java.time.Instant getCreatedAt();

        long getActiveMemoryCount();
    }

    interface AlbumPreviewProjection {
        Long getAlbumId();

        String getId();

        Long getMemoryId();

        String getContentType();

        String getPreviewObjectKey();
    }
}
