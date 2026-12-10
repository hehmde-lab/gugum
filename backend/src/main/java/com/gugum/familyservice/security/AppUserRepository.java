package com.gugum.familyservice.security;

import java.util.Optional;
import java.util.List;
import org.springframework.data.jpa.repository.JpaRepository;

public interface AppUserRepository extends JpaRepository<AppUser, Long> {
    Optional<AppUser> findByEmailIgnoreCase(String email);
    Optional<AppUser> findByExternalSubject(String subject);
    List<AppUser> findAllByOrderByEmailAsc();
}
