package com.gugum.familyservice.album;

import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestControllerAdvice;

@RestControllerAdvice
class AlbumExceptionHandler {
    @ExceptionHandler(AlbumService.AlbumNotFoundException.class) @ResponseStatus(HttpStatus.NOT_FOUND)
    Map<String, String> notFound() { return Map.of("error", "Album not found"); }

    @ExceptionHandler(AlbumService.AlbumRequiredException.class) @ResponseStatus(HttpStatus.BAD_REQUEST)
    Map<String, String> albumRequired() { return Map.of("error", "An album is required"); }
}
