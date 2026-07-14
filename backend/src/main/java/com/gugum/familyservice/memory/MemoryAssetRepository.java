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

    @Modifying
    @Query("delete from MemoryAsset asset where asset.memoryId = :memoryId")
    void deleteAllByMemoryId(@Param("memoryId") Long memoryId);
}
