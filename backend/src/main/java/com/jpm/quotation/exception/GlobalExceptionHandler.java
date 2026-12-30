package com.jpm.quotation.exception;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.core.AuthenticationException;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.multipart.MaxUploadSizeExceededException;

import java.util.Map;
import java.util.stream.Collectors;

@RestControllerAdvice
public class GlobalExceptionHandler {
    private static final Logger log = LoggerFactory.getLogger(GlobalExceptionHandler.class);

    private static ResponseEntity<Map<String, Object>> body(HttpStatus s, String msg) {
        return ResponseEntity.status(s).body(Map.of("status", s.value(), "error", s.getReasonPhrase(), "message", msg));
    }

    @ExceptionHandler(ApiException.class)
    ResponseEntity<?> api(ApiException e) { return body(e.status(), e.getMessage()); }

    @ExceptionHandler(MethodArgumentNotValidException.class)
    ResponseEntity<?> invalid(MethodArgumentNotValidException e) {
        String msg = e.getBindingResult().getFieldErrors().stream()
                .map(f -> f.getField() + ": " + f.getDefaultMessage()).collect(Collectors.joining("; "));
        return body(HttpStatus.BAD_REQUEST, msg);
    }

    @ExceptionHandler(DataIntegrityViolationException.class)
    ResponseEntity<?> integrity(DataIntegrityViolationException e) {
        return body(HttpStatus.CONFLICT, "Value already exists or is referenced by other records.");
    }

    @ExceptionHandler(MaxUploadSizeExceededException.class)
    ResponseEntity<?> tooBig(MaxUploadSizeExceededException e) { return body(HttpStatus.PAYLOAD_TOO_LARGE, "File is too large."); }

    @ExceptionHandler(AuthenticationException.class)
    ResponseEntity<?> auth(AuthenticationException e) { return body(HttpStatus.UNAUTHORIZED, "Invalid credentials."); }

    @ExceptionHandler(AccessDeniedException.class)
    ResponseEntity<?> denied(AccessDeniedException e) { return body(HttpStatus.FORBIDDEN, "Not allowed."); }

    /** The web app is newer than this server (it calls an action the server does not have yet). */
    @ExceptionHandler({org.springframework.web.HttpRequestMethodNotSupportedException.class,
            org.springframework.web.servlet.resource.NoResourceFoundException.class})
    ResponseEntity<?> notHere(Exception e) {
        log.warn("Request for an action this server version does not have: {}", e.getMessage());
        return body(HttpStatus.NOT_FOUND, "This action is not available on the server yet. The server needs the latest update.");
    }

    @ExceptionHandler(Exception.class)
    ResponseEntity<?> other(Exception e) {
        log.error("Unhandled error", e);
        return body(HttpStatus.INTERNAL_SERVER_ERROR, "Unexpected server error.");
    }
}
