package com.gugum.familyservice.memory;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.time.Instant;
import java.util.List;
import org.junit.jupiter.api.Test;

class DeletedMemoryCleanupServiceTest {

    @Test
    void delegatesEveryExpiredMemoryToTheSafePermanentDeletionPath() {
        MemoryRepository memories = mock(MemoryRepository.class);
        MemoryService memoryService = mock(MemoryService.class);
        Memory memory = mock(Memory.class);
        when(memory.getId()).thenReturn(42L);
        when(memories.findAllByPurgeAtLessThanEqualOrderByPurgeAtAsc(any(Instant.class)))
                .thenReturn(List.of(memory));

        new DeletedMemoryCleanupService(memories, memoryService).purgeExpiredMemories();

        verify(memoryService).purgeExpired(org.mockito.ArgumentMatchers.eq(42L), any(Instant.class));
    }
}
