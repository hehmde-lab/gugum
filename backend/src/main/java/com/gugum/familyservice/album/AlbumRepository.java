package com.gugum.familyservice.album;

import java.util.List;
import org.springframework.data.jpa.repository.JpaRepository;

public interface AlbumRepository extends JpaRepository<Album, Long> {
    List<Album> findAllByCollectionIdOrderByCreatedAtDesc(Long collectionId);
}
