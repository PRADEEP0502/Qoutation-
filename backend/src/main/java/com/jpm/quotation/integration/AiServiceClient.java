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
        return withRetry("inspect", () -> http.post().uri("/v1/inspect").contentType(MediaType.MULTIPART_FORM_DATA)
                .body(form(file, filename, contentType, null)).retrieve().body(InspectResult.class));
    }

    @Override
    public PageAnalysis analyzePage(byte[] file, String filename, String contentType, int pageNumber) {
        return withRetry("analyze page " + pageNumber, () -> http.post().uri("/v1/analyze/page").contentType(MediaType.MULTIPART_FORM_DATA)
                .body(form(file, filename, contentType, pageNumber)).retrieve().body(PageAnalysis.class));
    }

    private static LinkedMultiValueMap<String, Object> form(byte[] file, String filename, String contentType, Integer page) {
        var m = new LinkedMultiValueMap<String, Object>();
        m.add("file", new ByteArrayResource(file) {
            @Override public String getFilename() { return filename; }
        });
        if (page != null) m.add("page_number", String.valueOf(page));
        return m;
    }

    private <T> T withRetry(String what, java.util.function.Supplier<T> call) {
        RuntimeException last = null;
        for (int i = 1; i <= maxAttempts; i++) {
            try {
                return call.get();
            } catch (org.springframework.web.client.HttpClientErrorException e) {
                throw e; // 4xx will not succeed on retry
            } catch (RestClientException e) {
                // A read timeout or a 5xx means the AI service may already have called (and been billed by) Claude.
                // Only retry when the request never reached it (connection refused / reset before a response).
                boolean neverReached = e instanceof org.springframework.web.client.ResourceAccessException
                        && !(e.getCause() instanceof java.net.SocketTimeoutException);
                if (!neverReached) throw e;
                last = e;
                log.warn("AI service {} failed (attempt {}/{}): {}", what, i, maxAttempts, e.getMessage());
                try { Thread.sleep(500L * i * i); } catch (InterruptedException ie) { Thread.currentThread().interrupt(); break; }
            }
        }
        throw last == null ? new IllegalStateException("AI call interrupted") : last;
    }
}
