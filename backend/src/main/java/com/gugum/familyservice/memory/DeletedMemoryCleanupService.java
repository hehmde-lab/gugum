package com.gugum.familyservice.memory;

import java.time.Instant;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;

@Service
public class DeletedMemoryCleanupService {

    private static final Logger LOGGER = LoggerFactory.getLogger(DeletedMemoryCleanupService.class);

    private final MemoryRepository memories;
    private final MemoryService memoryService;

    public DeletedMemoryCleanupService(MemoryRepository memories, MemoryService memoryService) {
        this.memories = memories;
        this.memoryService = memoryService;
    }

    @Scheduled(fixedDelayString = "${app.memory.deleted-cleanup-interval-ms:3600000}")
    public void purgeExpiredMemories() {
        Instant cleanupTime = Instant.now();
        for (Memory memory : memories.findAllByPurgeAtLessThanEqualOrderByPurgeAtAsc(cleanupTime)) {
            try {
                memoryService.purgeExpired(memory.getId(), cleanupTime);
            } catch (RuntimeException exception) {
                LOGGER.warn("Unable to permanently delete expired memory {}", memory.getId(), exception);
            }
        }
    }
}
