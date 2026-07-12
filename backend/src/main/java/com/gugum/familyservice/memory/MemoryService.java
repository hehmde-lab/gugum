package com.gugum.familyservice.memory;

import java.util.List;
import org.springframework.stereotype.Service;

@Service
public class MemoryService {

    private final MemoryRepository memoryRepository;

    public MemoryService(MemoryRepository memoryRepository) {
        this.memoryRepository = memoryRepository;
    }

    public MemoryResponse create(String title, String content, String userRole) {
        ensureCanCreate(userRole);
        Memory memory = memoryRepository.save(new Memory(title, content, userRole));
        return MemoryResponse.from(memory);
    }

    public List<MemoryResponse> list(String userRole) {
        ensureCanRead(userRole);
        return memoryRepository.findAll().stream().map(MemoryResponse::from).toList();
    }

    private void ensureCanCreate(String userRole) {
        if (!UserRole.OWNER.name().equalsIgnoreCase(userRole)) {
            throw new IllegalArgumentException("Only owners can create memories");
        }
    }

    private void ensureCanRead(String userRole) {
        if (!UserRole.isAllowed(userRole)) {
            throw new IllegalArgumentException("Unauthorized role");
        }
    }
}

enum UserRole {
    OWNER,
    MEMBER,
    ADMIN;

    static boolean isAllowed(String userRole) {
        return userRole != null && (OWNER.name().equalsIgnoreCase(userRole)
                || MEMBER.name().equalsIgnoreCase(userRole)
                || ADMIN.name().equalsIgnoreCase(userRole));
    }
}
