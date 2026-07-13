package com.gugum.familyservice.collection;

import java.util.List;
import org.springframework.data.jpa.repository.JpaRepository;

public interface MemoryCollectionRepository extends JpaRepository<MemoryCollection, Long> {
    List<MemoryCollection> findAllByOrderByGlobalDescCreatedAtAsc();
}
