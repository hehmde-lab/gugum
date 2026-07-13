package com.gugum.familyservice.collection;

import java.util.List;
import org.springframework.data.jpa.repository.JpaRepository;

public interface CollectionAccessGrantRepository extends JpaRepository<CollectionAccessGrant, Long> {
    List<CollectionAccessGrant> findAllByCollectionId(Long collectionId);
    boolean existsByCollectionIdAndUserEmailIgnoreCase(Long collectionId, String userEmail);
    boolean existsByCollectionIdAndRole(Long collectionId, com.gugum.familyservice.security.UserRole role);
}
