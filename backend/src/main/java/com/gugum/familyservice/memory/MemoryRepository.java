package com.gugum.familyservice.memory;

import org.springframework.data.jpa.repository.JpaRepository;
import java.util.List;
import java.util.Optional;
import java.time.Instant;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface MemoryRepository extends JpaRepository<Memory, Long> {
    List<Memory> findAllByCollectionIdAndDeletedAtIsNullOrderByCreatedAtDesc(Long collectionId);
    List<Memory> findAllByCollectionIdAndDeletedAtIsNotNullOrderByDeletedAtDesc(Long collectionId);
    Optional<Memory> findByIdAndDeletedAtIsNull(Long id);
    Optional<Memory> findByIdAndDeletedAtIsNotNull(Long id);
    List<Memory> findAllByPurgeAtLessThanEqualOrderByPurgeAtAsc(Instant purgeAt);

    @Query(value = """
            select item.memory_id as "memoryId", item.title as title, item.description as description,
                   item.created_by_email as "createdByEmail", item.created_at as "createdAt",
                   item.asset_id as "assetId", item.filename as filename, item.content_type as "contentType",
                   item.size_bytes as "sizeBytes", item.asset_created_at as "assetCreatedAt", item.preview_object_key as "previewObjectKey",
                   item.preview_status as "previewStatus"
            from (
                select memory.id as memory_id, memory.title, memory.content as description,
                       memory.created_by_email, memory.created_at, asset.id as asset_id,
                       asset.original_filename as filename, asset.content_type,
                       coalesce(asset.uploaded_size_bytes, asset.expected_size_bytes) as size_bytes,
                       asset.created_at as asset_created_at, asset.preview_small_object_key as preview_object_key, asset.preview_status
                from memories memory
                join memory_assets asset on asset.memory_id = memory.id and asset.status = 'READY'
                where memory.collection_id = :collectionId and memory.deleted_at is null
                  and (cast(:albumId as bigint) is null or exists (select 1 from memory_albums membership
                                                   where membership.memory_id = memory.id and membership.album_id = :albumId))
                  and (cast(:mediaPrefix as varchar) is null or asset.content_type like concat(:mediaPrefix, '%'))
                  and (:hasCursor = false
                       or memory.created_at < :cursorCreatedAt
                       or (memory.created_at = :cursorCreatedAt and memory.id < :cursorMemoryId)
                       or (memory.created_at = :cursorCreatedAt and memory.id = :cursorMemoryId
                           and (asset.created_at > :cursorAssetCreatedAt
                                or (asset.created_at = :cursorAssetCreatedAt and asset.id > :cursorAssetId))))
                union all
                select memory.id as memory_id, memory.title, memory.content as description,
                       memory.created_by_email, memory.created_at, null as asset_id, null as filename,
                       null as content_type, null as size_bytes, timestamp '1970-01-01 00:00:00' as asset_created_at,
                       null as preview_object_key, null as preview_status
                from memories memory
                where memory.collection_id = :collectionId and memory.deleted_at is null
                  and cast(:mediaPrefix as varchar) is null
                  and (cast(:albumId as bigint) is null or exists (select 1 from memory_albums membership
                                                   where membership.memory_id = memory.id and membership.album_id = :albumId))
                  and not exists (select 1 from memory_assets asset where asset.memory_id = memory.id)
                  and (:hasCursor = false
                       or memory.created_at < :cursorCreatedAt
                       or (memory.created_at = :cursorCreatedAt and memory.id < :cursorMemoryId)
                       or (memory.created_at = :cursorCreatedAt and memory.id = :cursorMemoryId
                           and timestamp '1970-01-01 00:00:00' > :cursorAssetCreatedAt))
            ) item
            order by item.created_at desc, item.memory_id desc, item.asset_created_at asc, item.asset_id asc
            limit :limit
            """, nativeQuery = true)
    List<MemoryPreviewProjection> findPreviewItems(@Param("collectionId") Long collectionId,
            @Param("albumId") Long albumId, @Param("mediaPrefix") String mediaPrefix,
            @Param("hasCursor") boolean hasCursor, @Param("cursorCreatedAt") Instant cursorCreatedAt,
            @Param("cursorMemoryId") long cursorMemoryId, @Param("cursorAssetCreatedAt") Instant cursorAssetCreatedAt,
            @Param("cursorAssetId") String cursorAssetId, @Param("limit") int limit);

    @Query(value = """
            select memory.id as "memoryId", memory.title as title, memory.content as description,
                   memory.created_by_email as "createdByEmail", memory.created_at as "createdAt"
            from memories memory
            where memory.collection_id = :collectionId and memory.deleted_at is null
              and (cast(:albumId as bigint) is null or exists (select 1 from memory_albums membership
                                               where membership.memory_id = memory.id and membership.album_id = :albumId))
            order by memory.created_at desc, memory.id desc
            limit 5
            """, nativeQuery = true)
    List<MemoryLatestProjection> findLatestPreviewItems(@Param("collectionId") Long collectionId,
            @Param("albumId") Long albumId);

    @Query(value = """
            select count(*) from memories memory join memory_assets asset on asset.memory_id = memory.id and asset.status = 'READY'
            where memory.collection_id = :collectionId and memory.deleted_at is null
              and (cast(:albumId as bigint) is null or exists (select 1 from memory_albums membership
                                               where membership.memory_id = memory.id and membership.album_id = :albumId))
              and (cast(:mediaPrefix as varchar) is null or asset.content_type like concat(:mediaPrefix, '%'))
            """, nativeQuery = true)
    long countReadyPreviewItems(@Param("collectionId") Long collectionId, @Param("albumId") Long albumId,
            @Param("mediaPrefix") String mediaPrefix);

    @Query(value = """
            select count(*) from memories memory
            where memory.collection_id = :collectionId and memory.deleted_at is null and cast(:mediaPrefix as varchar) is null
              and (cast(:albumId as bigint) is null or exists (select 1 from memory_albums membership
                                               where membership.memory_id = memory.id and membership.album_id = :albumId))
              and not exists (select 1 from memory_assets asset where asset.memory_id = memory.id)
            """, nativeQuery = true)
    long countTextOnlyPreviewItems(@Param("collectionId") Long collectionId, @Param("albumId") Long albumId,
            @Param("mediaPrefix") String mediaPrefix);

    @Query(value = """
            select memory.id
            from memories memory
            join memory_albums membership on membership.memory_id = memory.id
            where memory.collection_id = :collectionId and memory.deleted_at is null and membership.album_id = :albumId
            order by memory.created_at desc, memory.id desc
            """, nativeQuery = true)
    List<Long> findActiveIdsByCollectionAndAlbum(@Param("collectionId") Long collectionId, @Param("albumId") Long albumId);

    @Query(value = """
            select memory.id
            from memories memory
            where memory.collection_id = :collectionId and memory.deleted_at is null
            order by memory.created_at desc, memory.id desc
            """, nativeQuery = true)
    List<Long> findActiveIdsByCollection(@Param("collectionId") Long collectionId);

    @Query(value = """
            select membership.memory_id as "memoryId", membership.album_id as "albumId", album.is_no_album as "noAlbum"
            from memory_albums membership
            join albums album on album.id = membership.album_id
            where membership.memory_id in :memoryIds
            """, nativeQuery = true)
    List<MemoryAlbumMembershipProjection> findAlbumMembershipsByMemoryIds(@Param("memoryIds") List<Long> memoryIds);

    interface MemoryLatestProjection {
        Long getMemoryId();
        String getTitle();
        String getDescription();
        String getCreatedByEmail();
        Instant getCreatedAt();
    }

    interface MemoryPreviewProjection {
        Long getMemoryId();
        String getTitle();
        String getDescription();
        String getCreatedByEmail();
        Instant getCreatedAt();
        String getAssetId();
        String getFilename();
        String getContentType();
        Long getSizeBytes();
        Instant getAssetCreatedAt();
        String getPreviewObjectKey();
        String getPreviewStatus();
    }

    interface MemoryAlbumMembershipProjection {
        Long getMemoryId();
        Long getAlbumId();
        boolean getNoAlbum();
    }
}
