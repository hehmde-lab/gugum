package com.gugum.familyservice.album;

import static com.gugum.familyservice.memory.MemoryRepository.BROWSEABLE_MEMORY;

import java.util.List;
import java.util.Optional;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface AlbumRepository extends JpaRepository<Album, Long> {
    @Query(
            value = "select exists(select 1 from sync_assignments where album_id=:id)",
            nativeQuery = true)
    boolean isAssigned(@Param("id") Long id);

    // FOR UPDATE also blocks new foreign-key references during membership reassignment.
    @Query(
            value =
                    """
            select * from albums
            where id = :id and collection_id = :collectionId and not is_no_album
            for update
            """,
            nativeQuery = true)
    Optional<Album> lockNamedAlbum(@Param("id") Long id, @Param("collectionId") Long collectionId);

    @Query(
            value =
                    """
        select exists (
            select 1 from memory_assets asset
            join memories memory on memory.id = asset.memory_id
            join memory_albums membership on membership.memory_id = memory.id
            where asset.id = :assetId and asset.status = 'READY'
              and (asset.content_type like 'image/%' or asset.content_type like 'video/%')
              and memory.deleted_at is null and memory.collection_id = :collectionId
              and membership.album_id = :albumId
        )
        """,
            nativeQuery = true)
    boolean isCoverCandidate(
            @Param("collectionId") Long collectionId,
            @Param("albumId") Long albumId,
            @Param("assetId") String assetId);

    // Serialize overlapping album deletions and membership changes in memory ID order.
    @Query(
            value =
                    """
        select id from memories
        where collection_id = :collectionId
          and id in (select memory_id from memory_albums where album_id = :albumId)
        order by id for update
        """,
            nativeQuery = true)
    List<Long> lockMemberIds(
            @Param("collectionId") Long collectionId, @Param("albumId") Long albumId);

    @Modifying
    @Query(
            value =
                    """
        update memory_albums
        set album_id = :noAlbumId
        where album_id = :albumId and not exists (
            select 1 from memory_albums other
            where other.memory_id = memory_albums.memory_id and other.album_id <> :albumId
        )
        """,
            nativeQuery = true)
    void reassignLastMemberships(
            @Param("albumId") Long albumId, @Param("noAlbumId") Long noAlbumId);

    @Modifying
    @Query(value = "delete from memory_albums where album_id = :albumId", nativeQuery = true)
    void removeMemberships(@Param("albumId") Long albumId);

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
                           order by case when asset.id = album.cover_asset_id then 0
                                         when asset.preview_small_object_key is null then 3
                                         when asset.content_type like 'image/%' then 1
                                         else 2 end,
                                    coalesce(memory.captured_at, memory.file_modified_at, memory.created_at) desc, memory.id desc,
                                    asset.created_at asc, asset.id asc
                       ) as preview_position
                from memory_albums membership
                join albums album on album.id = membership.album_id
                join memories memory on memory.id = membership.memory_id
                     and memory.collection_id = album.collection_id and memory.deleted_at is null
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
