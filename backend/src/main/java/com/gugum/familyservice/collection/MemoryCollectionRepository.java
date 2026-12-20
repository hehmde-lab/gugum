package com.gugum.familyservice.collection;

import java.util.List;
import org.springframework.data.jpa.repository.JpaRepository;

public interface MemoryCollectionRepository extends JpaRepository<MemoryCollection, Long> {
    boolean existsByPhoneOwnerId(Long phoneOwnerId);

    List<MemoryCollection> findAllByOrderByGlobalDescCreatedAtAsc();
}
