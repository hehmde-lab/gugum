package com.gugum.familyservice.memory;

import java.util.List;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;

public interface MemoryAssetRepository extends JpaRepository<MemoryAsset, String> {
    List<MemoryAsset> findAllByMemoryIdOrderByCreatedAtAsc(Long memoryId);
    Optional<MemoryAsset> findByIdAndMemoryId(String id, Long memoryId);
}
