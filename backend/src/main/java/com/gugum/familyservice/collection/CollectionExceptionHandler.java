package com.gugum.familyservice.collection;

import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestControllerAdvice;

@RestControllerAdvice
class CollectionExceptionHandler {

    @ExceptionHandler({CollectionAccessService.CollectionNotFoundException.class,
            CollectionAccessService.CollectionAccessGrantNotFoundException.class})
    @ResponseStatus(HttpStatus.NOT_FOUND)
    Map<String, String> collectionNotFound() {
        return Map.of("error", "Collection not found");
    }

    @ExceptionHandler(CollectionAccessService.UnknownUserException.class)
    @ResponseStatus(HttpStatus.NOT_FOUND)
    Map<String, String> userNotFound() {
        return Map.of("error", "User not found");
    }

    @ExceptionHandler(CollectionAccessService.DuplicateAccessGrantException.class)
    @ResponseStatus(HttpStatus.CONFLICT)
    Map<String, String> duplicateAccessGrant() {
        return Map.of("error", "Access is already configured for this user or role");
    }

    @ExceptionHandler(CollectionAccessService.AccessAlreadyCoveredException.class)
    @ResponseStatus(HttpStatus.CONFLICT)
    Map<String, String> accessAlreadyCovered() {
        return Map.of("error", "The requested access is already covered by existing permissions");
    }
}
