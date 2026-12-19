package com.gugum.familyservice.memory;

import jakarta.persistence.LockModeType;
import java.util.Collection;
import java.util.List;
import java.util.Optional;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.transaction.annotation.Transactional;

public interface MemoryAssetRepository extends JpaRepository<MemoryAsset, String> {
    // Unmapped to keep concurrent preview saves from overwriting backfilled digests.
    @Modifying(flushAutomatically = true)
    @Query(
            value =
                    "update memory_assets set sha256 = :digest, capture_checked = true where id = :assetId and status='READY'",
            nativeQuery = true)
    void recordDigest(@Param("assetId") String assetId, @Param("digest") byte[] digest);

    List<MemoryAsset> findAllByMemoryIdOrderByCreatedAtAsc(Long memoryId);

    List<MemoryAsset> findAllByMemoryIdInOrderByCreatedAtAscIdAsc(Collection<Long> memoryIds);

    Optional<MemoryAsset> findByIdAndMemoryId(String id, Long memoryId);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query(
            "select asset from MemoryAsset asset where asset.id = :id and asset.memoryId = :memoryId")
    Optional<MemoryAsset> lockByIdAndMemoryId(
            @Param("id") String id, @Param("memoryId") Long memoryId);

    List<MemoryAsset> findByStatusAndObjectKeyEndingWithAndCreatedAtBeforeOrderByCreatedAtAsc(
            MemoryAssetStatus status, String suffix, java.time.Instant cutoff, Pageable pageable);

    List<MemoryAsset> findByStatusAndPreviewStatusInOrderByCreatedAtAsc(
            MemoryAssetStatus status, Collection<PreviewStatus> previewStatuses, Pageable pageable);

    @Modifying
    @Transactional
    @Query(
            """
            update MemoryAsset asset
            set asset.previewStatus = :processing
            where asset.id = :assetId and asset.status = :status and asset.previewStatus in :claimableStatuses
            """)
    int claimPreview(
            @Param("assetId") String assetId,
            @Param("status") MemoryAssetStatus status,
            @Param("claimableStatuses") Collection<PreviewStatus> claimableStatuses,
            @Param("processing") PreviewStatus processing);

    @Query(
            value =
                    """
            select ranked.id as id, ranked.memory_id as "memoryId", ranked.preview_small_object_key as "previewObjectKey",
                   ranked.original_filename as filename, ranked.content_type as "contentType",
                   ranked.size_bytes as "sizeBytes", ranked.preview_status as "previewStatus"
            from (
                select asset.id, asset.memory_id, asset.preview_small_object_key, asset.preview_status, asset.original_filename, asset.content_type,
                       coalesce(asset.uploaded_size_bytes, asset.expected_size_bytes) as size_bytes,
                       row_number() over (partition by asset.memory_id
                                          order by case when asset.content_type like 'image/%' then 0 else 1 end,
                                                   asset.created_at asc, asset.id asc) as preview_position
                from memory_assets asset
                where asset.memory_id in (:memoryIds) and asset.status = 'READY'
            ) ranked
            where ranked.preview_position = 1
            """,
            nativeQuery = true)
    List<MemoryPreviewAssetProjection> findFirstReadyPreviewByMemoryIds(
            @Param("memoryIds") List<Long> memoryIds);

    @Modifying
    @Query("delete from MemoryAsset asset where asset.memoryId = :memoryId")
    void deleteAllByMemoryId(@Param("memoryId") Long memoryId);

    interface MemoryPreviewAssetProjection {
        String getId();

        Long getMemoryId();

        String getPreviewObjectKey();

        String getFilename();

        String getContentType();

        Long getSizeBytes();

        String getPreviewStatus();
    }
}
