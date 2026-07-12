package com.gugum.familyservice.memory;

import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/memories")
public class MemoryController {

    private final MemoryService memoryService;

    public MemoryController(MemoryService memoryService) {
        this.memoryService = memoryService;
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public MemoryResponse createMemory(@RequestBody MemoryRequest request,
                                       @RequestHeader(value = "X-User-Role", defaultValue = "MEMBER") String userRole) {
        return memoryService.create(request.title(), request.content(), userRole);
    }

    @GetMapping
    public List<MemoryResponse> listMemories(@RequestHeader(value = "X-User-Role", defaultValue = "MEMBER") String userRole) {
        return memoryService.list(userRole);
    }
}

record MemoryRequest(String title, String content) {
}

record MemoryResponse(Long id, String title, String content, String createdByRole) {
    static MemoryResponse from(Memory memory) {
        return new MemoryResponse(memory.getId(), memory.getTitle(), memory.getContent(), memory.getCreatedByRole());
    }
}
