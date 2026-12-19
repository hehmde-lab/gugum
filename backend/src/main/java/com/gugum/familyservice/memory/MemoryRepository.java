package com.gugum.familyservice.memory;

import jakarta.persistence.LockModeType;
import java.time.Instant;
import java.time.temporal.TemporalAccessor;
import java.util.List;
import java.util.Optional;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface MemoryRepository extends JpaRepository<Memory, Long> {
    String DATE_FILTER =
            """
              and (:#{#dates.start == null} = true or
                   case when memory.capture_time_unzoned and memory.captured_at is not null
                        then memory.captured_at >= :#{#dates.wallStart}
                        else coalesce(memory.captured_at, memory.file_modified_at, memory.created_at) >= :#{#dates.start} end)
              and (:#{#dates.end == null} = true or
                   case when memory.capture_time_unzoned and memory.captured_at is not null
                        then memory.captured_at < :#{#dates.wallEnd}
                        else coalesce(memory.captured_at, memory.file_modified_at, memory.created_at) < :#{#dates.end} end)
            """;

    // Existing memories may have pending attachments. Only an initial upload is unpublished.
    String BROWSEABLE_MEMORY =
            " and not exists (select 1 from memory_assets asset where asset.memory_id = memory.id"
                    + " and asset.status = 'PENDING_UPLOAD' and asset.object_key like '%"
                    + MemoryAsset.INITIAL_PENDING_SUFFIX
                    + "') ";

    String TEXT_PREVIEW =
            BROWSEABLE_MEMORY
                    + " and not exists (select 1 from memory_assets asset where asset.memory_id = memory.id"
                    + " and asset.status = 'READY') ";

    @Query(
            value =
                    """
            select memory.* from memories memory
            where memory.collection_id = :collectionId and memory.deleted_at is null
            """
                            + BROWSEABLE_MEMORY
                            + "order by coalesce(memory.captured_at, memory.file_modified_at, memory.created_at) desc, memory.id desc",
            nativeQuery = true)
    List<Memory> findActiveByCollectionOrderByMemoryDate(@Param("collectionId") Long collectionId);

    // Camera wall times and actual instants may fall on different calendar days.
    @Query(
            value =
                    """
            select (memory.capture_time_unzoned and memory.captured_at is not null) as "wall",
                   min(coalesce(memory.captured_at, memory.file_modified_at, memory.created_at)) at time zone 'UTC' as "earliest",
                   max(coalesce(memory.captured_at, memory.file_modified_at, memory.created_at)) at time zone 'UTC' as "latest"
            from memories memory
            where memory.collection_id = :collectionId and memory.deleted_at is null
            """
                            + BROWSEABLE_MEMORY
                            + "group by (memory.capture_time_unzoned and memory.captured_at is not null)",
            nativeQuery = true)
    List<DateExtremes> dateExtremes(@Param("collectionId") Long collectionId);

    interface DateExtremes {
        boolean getWall();

        TemporalAccessor getEarliest();

        TemporalAccessor getLatest();
    }

    List<Memory> findAllByCollectionIdAndDeletedAtIsNotNullOrderByDeletedAtDesc(Long collectionId);

    String RECOVERABLE =
            """
            from Memory m where m.collectionId = :collectionId and m.deletedAt is not null
            and m.purgeAt > :now order by m.deletedAt desc, m.id desc
            """;

    @Query("select m " + RECOVERABLE)
    Page<Memory> deletedPage(
            @Param("collectionId") Long collectionId, @Param("now") Instant now, Pageable pageable);

    @Query(
            "select new com.gugum.familyservice.memory.DeletedMemorySelection(m.id, m.deletedAt) "
                    + RECOVERABLE)
    List<DeletedMemorySelection> deletedSelection(
            @Param("collectionId") Long collectionId, @Param("now") Instant now);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    Optional<Memory> findLockedByCollectionIdAndIdAndDeletedAtIsNotNull(Long collectionId, Long id);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    Optional<Memory> findLockedByIdAndDeletedAtIsNotNull(Long id);

    @Query(
            value =
                    "select memory.* from memories memory where memory.id = :id and memory.deleted_at is null"
                            + BROWSEABLE_MEMORY,
            nativeQuery = true)
    Optional<Memory> findByIdAndDeletedAtIsNull(@Param("id") Long id);

    interface TrashTarget {
        Long getId();

        boolean getDeleted();
    }

    @Query(
            value =
                    """
            select memory.id as "id", memory.deleted_at is not null as "deleted" from memories memory
            where memory.collection_id = :collectionId and memory.id in :ids
            """
                            + BROWSEABLE_MEMORY
                            + " order by memory.id for update",
            nativeQuery = true)
    List<TrashTarget> lockTrashTargets(
            @Param("collectionId") Long collectionId, @Param("ids") List<Long> ids);

    @Modifying
    @Query(
            """
            update Memory m set m.deletedAt = :deletedAt, m.deletedByEmail = :actor, m.purgeAt = :purgeAt
            where m.collectionId = :collectionId and m.id in :ids and m.deletedAt is null
            """)
    int trash(
            @Param("collectionId") Long collectionId,
            @Param("ids") List<Long> ids,
            @Param("actor") String actor,
            @Param("deletedAt") Instant deletedAt,
            @Param("purgeAt") Instant purgeAt);

    @Query(
            value =
                    "select memory.* from memories memory where memory.id = :id and memory.collection_id = :collectionId and memory.deleted_at is null"
                            + BROWSEABLE_MEMORY
                            + " for update",
            nativeQuery = true)
    Optional<Memory> lockForMembershipChange(
            @Param("collectionId") Long collectionId, @Param("id") Long id);

    Optional<Memory> findUploadTargetByIdAndDeletedAtIsNull(Long id);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select memory from Memory memory where memory.id = :id and memory.deletedAt is null")
    Optional<Memory> lockActiveById(@Param("id") Long id);

    Optional<Memory> findByIdAndDeletedAtIsNotNull(Long id);

    List<Memory> findAllByPurgeAtLessThanEqualOrderByPurgeAtAsc(Instant purgeAt);

    @Query(
            value =
                    """
            select item.memory_id as "memoryId", item.title as title, item.description as description,
                   item.created_by_email as "createdByEmail", item.created_at at time zone 'UTC' as "createdUtc",
                   item.file_modified_at at time zone 'UTC' as "fileModifiedUtc",
                   item.memory_date at time zone 'UTC' as "memoryDateUtc",
                   item.captured_at at time zone 'UTC' as "capturedUtc",
                   item.capture_time_unzoned as "captureTimeUnzoned",
                   item.asset_id as "assetId", item.filename as filename, item.content_type as "contentType",
                   item.size_bytes as "sizeBytes", item.asset_created_at at time zone 'UTC' as "assetCreatedUtc",
                   item.preview_object_key as "previewObjectKey",
                   item.preview_status as "previewStatus"
            from (
                select memory.id as memory_id, memory.title, memory.content as description,
                       memory.created_by_email, memory.created_at, memory.file_modified_at, memory.captured_at, memory.capture_time_unzoned,
                       coalesce(memory.captured_at, memory.file_modified_at, memory.created_at) as memory_date, asset.id as asset_id,
                       asset.original_filename as filename, asset.content_type,
                       coalesce(asset.uploaded_size_bytes, asset.expected_size_bytes) as size_bytes,
                       asset.created_at as asset_created_at, asset.preview_small_object_key as preview_object_key, asset.preview_status
                from memories memory
                join memory_assets asset on asset.memory_id = memory.id and asset.status = 'READY'
                where memory.collection_id = :collectionId and memory.deleted_at is null
                  and (cast(:albumId as bigint) is null or exists (select 1 from memory_albums membership
                                                   where membership.memory_id = memory.id and membership.album_id = :albumId))
                  and (cast(:mediaPrefix as varchar) is null or asset.content_type like concat(:mediaPrefix, '%'))
            """
                            + DATE_FILTER
                            + """
                union all
                select memory.id as memory_id, memory.title, memory.content as description,
                       memory.created_by_email, memory.created_at, memory.file_modified_at, memory.captured_at, memory.capture_time_unzoned,
                       coalesce(memory.captured_at, memory.file_modified_at, memory.created_at) as memory_date, null as asset_id, null as filename,
                       null as content_type, null as size_bytes, timestamp '1970-01-01 00:00:00' as asset_created_at,
                       null as preview_object_key, null as preview_status
                from memories memory
                where memory.collection_id = :collectionId and memory.deleted_at is null
                  and cast(:mediaPrefix as varchar) is null
                  and (cast(:albumId as bigint) is null or exists (select 1 from memory_albums membership
                                                   where membership.memory_id = memory.id and membership.album_id = :albumId))
            """
                            + TEXT_PREVIEW
                            + DATE_FILTER
                            + """
            ) item
            where :hasCursor = false
               or item.memory_date < :cursorMemoryDate
               or (item.memory_date = :cursorMemoryDate and item.memory_id < :cursorMemoryId)
               or (item.memory_date = :cursorMemoryDate and item.memory_id = :cursorMemoryId
                   and (item.asset_created_at > :cursorAssetCreatedAt
                        or (item.asset_created_at = :cursorAssetCreatedAt and item.asset_id > :cursorAssetId)))
            order by item.memory_date desc, item.memory_id desc, item.asset_created_at asc, item.asset_id asc
            limit :limit
            """,
            nativeQuery = true)
    List<MemoryPreviewProjection> findPreviewItems(
            @Param("collectionId") Long collectionId,
            @Param("dates") MemoryDates.Bounds dates,
            @Param("albumId") Long albumId,
            @Param("mediaPrefix") String mediaPrefix,
            @Param("hasCursor") boolean hasCursor,
            @Param("cursorMemoryDate") Instant cursorMemoryDate,
            @Param("cursorMemoryId") long cursorMemoryId,
            @Param("cursorAssetCreatedAt") Instant cursorAssetCreatedAt,
            @Param("cursorAssetId") String cursorAssetId,
            @Param("limit") int limit);

    @Query(
            value =
                    """
            select memory.id as "memoryId", memory.title as title, memory.content as description,
                   memory.created_by_email as "createdByEmail", memory.created_at at time zone 'UTC' as "createdUtc",
                   memory.file_modified_at at time zone 'UTC' as "fileModifiedUtc",
                   memory.captured_at at time zone 'UTC' as "capturedUtc",
                   memory.capture_time_unzoned as "captureTimeUnzoned"
            from memories memory
            where memory.collection_id = :collectionId and memory.deleted_at is null
              and (cast(:albumId as bigint) is null or exists (select 1 from memory_albums membership
                                               where membership.memory_id = memory.id and membership.album_id = :albumId))
            """
                            + BROWSEABLE_MEMORY
                            + DATE_FILTER
                            + """
            order by coalesce(memory.captured_at, memory.file_modified_at, memory.created_at) desc, memory.id desc
            limit 5
            """,
            nativeQuery = true)
    List<MemoryLatestProjection> findLatestPreviewItems(
            @Param("collectionId") Long collectionId,
            @Param("albumId") Long albumId,
            @Param("dates") MemoryDates.Bounds dates);

    @Query(
            value =
                    """
            select count(*) from memories memory join memory_assets asset on asset.memory_id = memory.id and asset.status = 'READY'
            where memory.collection_id = :collectionId and memory.deleted_at is null
              and (cast(:albumId as bigint) is null or exists (select 1 from memory_albums membership
                                               where membership.memory_id = memory.id and membership.album_id = :albumId))
              and (cast(:mediaPrefix as varchar) is null or asset.content_type like concat(:mediaPrefix, '%'))
            """
                            + DATE_FILTER,
            nativeQuery = true)
    long countReadyPreviewItems(
            @Param("collectionId") Long collectionId,
            @Param("dates") MemoryDates.Bounds dates,
            @Param("albumId") Long albumId,
            @Param("mediaPrefix") String mediaPrefix);

    @Query(
            value =
                    """
            select count(*) from memories memory
            where memory.collection_id = :collectionId and memory.deleted_at is null and cast(:mediaPrefix as varchar) is null
              and (cast(:albumId as bigint) is null or exists (select 1 from memory_albums membership
                                               where membership.memory_id = memory.id and membership.album_id = :albumId))
            """
                            + TEXT_PREVIEW
                            + DATE_FILTER,
            nativeQuery = true)
    long countTextOnlyPreviewItems(
            @Param("collectionId") Long collectionId,
            @Param("dates") MemoryDates.Bounds dates,
            @Param("albumId") Long albumId,
            @Param("mediaPrefix") String mediaPrefix);

    @Query(
            value =
                    """
            select memory.id
            from memories memory
            where memory.collection_id = :collectionId and memory.deleted_at is null
              and (cast(:albumId as bigint) is null or exists (select 1 from memory_albums membership
                                               where membership.memory_id = memory.id and membership.album_id = :albumId))
            """
                            + BROWSEABLE_MEMORY
                            + DATE_FILTER
                            + """
            order by coalesce(memory.captured_at, memory.file_modified_at, memory.created_at) desc, memory.id desc
            """,
            nativeQuery = true)
    List<Long> findActiveIdsByCollection(
            @Param("collectionId") Long collectionId,
            @Param("albumId") Long albumId,
            @Param("dates") MemoryDates.Bounds dates);

    @Query(
            value =
                    """
            select membership.memory_id as "memoryId", membership.album_id as "albumId", album.is_no_album as "noAlbum"
            from memory_albums membership
            join albums album on album.id = membership.album_id
            where membership.memory_id in :memoryIds
            """,
            nativeQuery = true)
    List<MemoryAlbumMembershipProjection> findAlbumMembershipsByMemoryIds(
            @Param("memoryIds") List<Long> memoryIds);

    interface MemoryLatestProjection {
        Long getMemoryId();

        String getTitle();

        String getDescription();

        String getCreatedByEmail();

        // PostgreSQL projects timestamp with time zone as Instant, H2 as OffsetDateTime.
        TemporalAccessor getCreatedUtc();

        TemporalAccessor getFileModifiedUtc();

        TemporalAccessor getCapturedUtc();

        default Instant getFileModifiedAt() {
            var modified = getFileModifiedUtc();
            return modified == null ? null : Instant.from(modified);
        }

        default Instant getCreatedAt() {
            return Instant.from(getCreatedUtc());
        }

        default Instant getCapturedAt() {
            var captured = getCapturedUtc();
            return captured == null ? null : Instant.from(captured);
        }

        Boolean getCaptureTimeUnzoned();
    }

    interface MemoryPreviewProjection extends MemoryLatestProjection {
        String getAssetId();

        String getFilename();

        String getContentType();

        Long getSizeBytes();

        TemporalAccessor getMemoryDateUtc();

        TemporalAccessor getAssetCreatedUtc();

        default Instant getAssetCreatedAt() {
            return Instant.from(getAssetCreatedUtc());
        }

        String getPreviewObjectKey();

        String getPreviewStatus();
    }

    interface MemoryAlbumMembershipProjection {
        Long getMemoryId();

        Long getAlbumId();

        boolean getNoAlbum();
    }
}
