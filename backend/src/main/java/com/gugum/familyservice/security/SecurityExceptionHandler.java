package com.gugum.familyservice.security;

import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.AuthenticationException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestControllerAdvice;

@RestControllerAdvice
public class SecurityExceptionHandler {
    @ExceptionHandler(AuthenticationException.class)
    @ResponseStatus(HttpStatus.UNAUTHORIZED)
    Map<String, String> invalidCredentials() {
        return Map.of("error", "Invalid email or password");
    }

    @ExceptionHandler(UserAccountService.DuplicateEmailException.class)
    @ResponseStatus(HttpStatus.CONFLICT)
    Map<String, String> duplicateEmail() {
        return Map.of("error", "An account with this email already exists");
    }
}
