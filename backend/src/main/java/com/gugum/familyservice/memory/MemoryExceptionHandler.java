package com.gugum.familyservice.memory;

import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import com.gugum.familyservice.media.S3MediaStorage.MediaStorageException;

@RestControllerAdvice
public class MemoryExceptionHandler {

    @ExceptionHandler(MemoryService.UploadCapacityException.class)
    @ResponseStatus(HttpStatus.SERVICE_UNAVAILABLE)
    public Map<String, String> handleUploadCapacity() { return Map.of("error", "Upload capacity is temporarily exhausted"); }

    @ExceptionHandler({MemoryService.MemoryNotFoundException.class, MemoryService.MemoryAssetNotFoundException.class})
    @ResponseStatus(HttpStatus.NOT_FOUND)
    public Map<String, String> handleNotFound(RuntimeException exception) {
        return Map.of("error", "Memory or media asset was not found");
    }

    @ExceptionHandler({MemoryService.InvalidAssetStateException.class, MemoryService.InvalidAlbumMembershipException.class})
    @ResponseStatus(HttpStatus.CONFLICT)
    public Map<String, String> handleInvalidAssetState(RuntimeException exception) {
        return Map.of("error", exception.getMessage());
    }

    @ExceptionHandler(MemoryService.InvalidPreviewCursorException.class)
    @ResponseStatus(HttpStatus.BAD_REQUEST)
    public Map<String, String> handleInvalidPreviewCursor() {
        return Map.of("error", "The preview cursor is invalid");
    }

    @ExceptionHandler(MemoryService.DeletedMemoryExpiredException.class)
    @ResponseStatus(HttpStatus.GONE)
    public Map<String, String> handleDeletedMemoryExpired() {
        return Map.of("error", "The deleted memory retention period has expired");
    }

    @ExceptionHandler(MediaStorageException.class)
    @ResponseStatus(HttpStatus.SERVICE_UNAVAILABLE)
    public Map<String, String> handleStorageFailure(RuntimeException exception) {
        return Map.of("error", "Media storage is temporarily unavailable");
    }
}
