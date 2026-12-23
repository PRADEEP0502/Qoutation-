package com.jpm.quotation.integration;

import com.jpm.quotation.config.AppProperties;
import com.jpm.quotation.integration.AiDtos.InspectResult;
import com.jpm.quotation.integration.AiDtos.PageAnalysis;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.core.io.ByteArrayResource;
import org.springframework.http.MediaType;
import org.springframework.http.client.SimpleClientHttpRequestFactory;
import org.springframework.stereotype.Component;
import org.springframework.util.LinkedMultiValueMap;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;

/** Secured REST client for the Python AI service, with timeout and bounded retries. */
@Component
public class AiServiceClient implements AiGateway {
    private static final Logger log = LoggerFactory.getLogger(AiServiceClient.class);
    private final RestClient http;
    private final int maxAttempts;

    public AiServiceClient(AppProperties props) {
        var ai = props.ai();
        if (ai.internalToken() == null || ai.internalToken().isBlank()) {
            log.warn("AI_INTERNAL_TOKEN is not set: calls to the AI service will be rejected.");
        }
        SimpleClientHttpRequestFactory f = new SimpleClientHttpRequestFactory();
        f.setConnectTimeout((int) java.time.Duration.ofSeconds(5).toMillis());
        f.setReadTimeout((int) ai.timeout().toMillis());
        this.http = RestClient.builder().baseUrl(ai.baseUrl()).requestFactory(f)
                .defaultHeader("X-Internal-Token", ai.internalToken() == null ? "" : ai.internalToken()).build();
        this.maxAttempts = Math.max(1, ai.maxAttempts());
    }

    @Override
    public InspectResult inspect(byte[] file, String filename, String contentType) {
        return withRetry("inspect", () -> read(http.post().uri("/v1/inspect").contentType(MediaType.MULTIPART_FORM_DATA)
                .body(form(file, filename, contentType, null)).retrieve().toEntity(byte[].class), "inspect", InspectResult.class));
    }

    @Override
    public PageAnalysis analyzePage(byte[] file, String filename, String contentType, int pageNumber) {
        return withRetry("analyze page " + pageNumber, () -> read(http.post().uri("/v1/analyze/page").contentType(MediaType.MULTIPART_FORM_DATA)
                .body(form(file, filename, contentType, pageNumber)).retrieve().toEntity(byte[].class), "analyze page " + pageNumber, PageAnalysis.class));
    }

    @Override
    public com.fasterxml.jackson.databind.JsonNode chatTurn(com.fasterxml.jackson.databind.JsonNode contents, String today) {
        var body = JSON.createObjectNode();
        body.set("contents", contents);
        body.put("today", today);
        return withRetry("chat", () -> read(http.post().uri("/v1/chat/turn").contentType(MediaType.APPLICATION_JSON)
                .body(body.toString()).retrieve().toEntity(byte[].class), "chat", com.fasterxml.jackson.databind.JsonNode.class));
    }

    private static final com.fasterxml.jackson.databind.ObjectMapper JSON = new com.fasterxml.jackson.databind.ObjectMapper();

    /**
     * Parses the reply whatever its Content-Type header says. A cut-off or empty reply (for example when the host
     * restarts the AI service mid-answer) becomes a short message that says what arrived, instead of a converter error.
     */
    static <T> T read(org.springframework.http.ResponseEntity<byte[]> r, String what, Class<T> type) {
        byte[] body = r.getBody();
        int n = body == null ? 0 : body.length;
        try {
            if (n == 0) throw new java.io.IOException("empty");
            return JSON.readValue(body, type);
        } catch (java.io.IOException e) {
            String ct = String.valueOf(r.getHeaders().getContentType());
            log.warn("AI service {} sent an unreadable reply: HTTP {}, {} bytes, content type {}: {}", what, r.getStatusCode().value(), n, ct, e.getMessage());
            throw new IllegalStateException("AI service sent an incomplete reply (" + n + " bytes). Retry the page.", e);
        }
    }

    private static LinkedMultiValueMap<String, Object> form(byte[] file, String filename, String contentType, Integer page) {
        var m = new LinkedMultiValueMap<String, Object>();
        m.add("file", new ByteArrayResource(file) {
            @Override public String getFilename() { return filename; }
        });
        if (page != null) m.add("page_number", String.valueOf(page));
        return m;
    }

    /**
     * A free-tier host (Render) puts an idle AI service to sleep and answers 503 "application loading" while it wakes.
     * The AI service itself never returns 503 (it uses 502 when the model call fails), so a 503 means the request never
     * reached it and no model was billed: wait and retry for up to about two and a half minutes.
     */
    long wakeDelayMillis = 5_000;
    int wakeAttempts = 8;

    private <T> T withRetry(String what, java.util.function.Supplier<T> call) {
        RuntimeException last = null;
        int failures = 0, wakes = 0;
        while (true) {
            try {
                return call.get();
            } catch (org.springframework.web.client.HttpStatusCodeException e) {
                if (e.getStatusCode().value() == 503 && wakes < wakeAttempts) {
                    wakes++;
                    log.info("AI service is starting up (HTTP 503) during {}; waiting before retry {}/{}", what, wakes, wakeAttempts);
                    if (!pause(Math.min(wakeDelayMillis * wakes, 30_000))) throw concise(e);
                    continue;
                }
                throw concise(e); // 4xx will not succeed; 502/504 may already have been billed
            } catch (RestClientException e) {
                // A read timeout means the AI service may already have called (and been billed by) the model.
                // Only retry when the request never reached it (connection refused / reset before a response).
                boolean neverReached = e instanceof org.springframework.web.client.ResourceAccessException
                        && !(e.getCause() instanceof java.net.SocketTimeoutException);
                if (!neverReached) throw e;
                last = e;
                failures++;
                log.warn("AI service {} failed (attempt {}/{}): {}", what, failures, maxAttempts, e.getMessage());
                if (failures >= maxAttempts || !pause(500L * failures * failures)) break;
            }
        }
        throw last == null ? new IllegalStateException("AI call interrupted") : last;
    }

    private static boolean pause(long ms) {
        try { Thread.sleep(ms); return true; } catch (InterruptedException ie) { Thread.currentThread().interrupt(); return false; }
    }

    /** Keeps HTML error pages out of the messages people see on the upload and review screens. */
    static IllegalStateException concise(org.springframework.web.client.HttpStatusCodeException e) {
        int code = e.getStatusCode().value();
        String body = e.getResponseBodyAsString();
        String text;
        if (code == 503) text = "AI service is not available right now (it may still be starting). Retry in a minute.";
        else if (body == null || body.isBlank() || body.trim().startsWith("<")) text = "AI service error";
        else {
            String detail = body.trim();
            try { // FastAPI errors look like {"detail": "..."}
                var node = new com.fasterxml.jackson.databind.ObjectMapper().readTree(detail);
                if (node.hasNonNull("detail")) detail = node.get("detail").isTextual() ? node.get("detail").asText() : node.get("detail").toString();
            } catch (Exception ignored) { /* not JSON: keep the raw text */ }
            text = detail.length() > 300 ? detail.substring(0, 300) + "..." : detail;
        }
        return new IllegalStateException("HTTP " + code + ": " + text, e);
    }
}
