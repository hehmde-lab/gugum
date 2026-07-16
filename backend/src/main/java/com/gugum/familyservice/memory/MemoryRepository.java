package com.gugum.familyservice.memory;

import org.springframework.data.jpa.repository.JpaRepository;
import java.util.List;
import java.util.Optional;
import java.time.Instant;

public interface MemoryRepository extends JpaRepository<Memory, Long> {
    List<Memory> findAllByCollectionIdAndDeletedAtIsNullOrderByCreatedAtDesc(Long collectionId);
    List<Memory> findAllByCollectionIdAndDeletedAtIsNotNullOrderByDeletedAtDesc(Long collectionId);
    Optional<Memory> findByIdAndDeletedAtIsNull(Long id);
    Optional<Memory> findByIdAndDeletedAtIsNotNull(Long id);
    List<Memory> findAllByPurgeAtLessThanEqualOrderByPurgeAtAsc(Instant purgeAt);
}
