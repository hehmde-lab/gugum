package com.gugum.familyservice.security;

import java.util.List;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.transaction.annotation.Transactional;

public interface AppUserRepository extends JpaRepository<AppUser, Long> {
    Optional<AppUser> findByEmailIgnoreCase(String email);

    Optional<AppUser> findByExternalSubject(String subject);

    List<AppUser> findAllByOrderByEmailAsc();

    @Transactional
    @Modifying
    @Query(
            "update AppUser u set u.displayName = :name where u.externalSubject = :subject and u.enabled = true")
    int updateDisplayName(@Param("subject") String subject, @Param("name") String name);
}
