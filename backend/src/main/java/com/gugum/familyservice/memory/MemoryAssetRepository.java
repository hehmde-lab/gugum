package com.gugum.familyservice.memory;

import java.util.List;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface MemoryAssetRepository extends JpaRepository<MemoryAsset, String> {
    List<MemoryAsset> findAllByMemoryIdOrderByCreatedAtAsc(Long memoryId);
    Optional<MemoryAsset> findByIdAndMemoryId(String id, Long memoryId);

    @Query(value = """
            select ranked.id as id, ranked.memory_id as memoryId, ranked.object_key as objectKey,
                   ranked.original_filename as filename, ranked.content_type as contentType,
                   ranked.size_bytes as sizeBytes
            from (
                select asset.id, asset.memory_id, asset.object_key, asset.original_filename, asset.content_type,
                       coalesce(asset.uploaded_size_bytes, asset.expected_size_bytes) as size_bytes,
                       row_number() over (partition by asset.memory_id
                                          order by case when asset.content_type like 'image/%' then 0 else 1 end,
                                                   asset.created_at asc, asset.id asc) as preview_position
                from memory_assets asset
                where asset.memory_id in (:memoryIds) and asset.status = 'READY'
            ) ranked
            where ranked.preview_position = 1
            """, nativeQuery = true)
    List<MemoryPreviewAssetProjection> findFirstReadyPreviewByMemoryIds(@Param("memoryIds") List<Long> memoryIds);

    @Modifying
    @Query("delete from MemoryAsset asset where asset.memoryId = :memoryId")
    void deleteAllByMemoryId(@Param("memoryId") Long memoryId);

    interface MemoryPreviewAssetProjection {
        String getId();
        Long getMemoryId();
        String getObjectKey();
        String getFilename();
        String getContentType();
        Long getSizeBytes();
    }
}
