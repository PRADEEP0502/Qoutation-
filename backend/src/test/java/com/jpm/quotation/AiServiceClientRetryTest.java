package com.jpm.quotation;

import com.jpm.quotation.config.AppProperties;
import com.jpm.quotation.integration.AiServiceClient;
import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;

import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.concurrent.atomic.AtomicInteger;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** A sleeping free-tier AI service answers 503 with an HTML page until it wakes; uploads must wait instead of failing. */
class AiServiceClientRetryTest {
    HttpServer server;

    private AiServiceClient client(int status503Count, int finalStatus, String finalBody, AtomicInteger calls) throws Exception {
        server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/v1/inspect", ex -> {
            int n = calls.incrementAndGet();
            int code = n <= status503Count ? 503 : finalStatus;
            byte[] b = (n <= status503Count ? "<!doctype html><title>Render - Application loading</title>" : finalBody).getBytes(StandardCharsets.UTF_8);
            ex.getResponseHeaders().add("Content-Type", n <= status503Count ? "text/html" : "application/json");
            ex.sendResponseHeaders(code, b.length);
            ex.getResponseBody().write(b);
            ex.close();
        });
        server.start();
        var props = new AppProperties(null, new AppProperties.Ai("http://127.0.0.1:" + server.getAddress().getPort(), "t", Duration.ofSeconds(10), 2),
                null, null, null, null);
        AiServiceClient c = new AiServiceClient(props);
        var f = AiServiceClient.class.getDeclaredField("wakeDelayMillis"); f.setAccessible(true); f.setLong(c, 1);
        return c;
    }

    @AfterEach void stop() { if (server != null) server.stop(0); }

    @Test
    void waitsForASleepingServiceToWakeUp() throws Exception {
        AtomicInteger calls = new AtomicInteger();
        var r = client(3, 200, "{\"kind\":\"PDF\",\"page_count\":2}", calls).inspect(new byte[]{1}, "a.pdf", "application/pdf");
        assertThat(r.pageCount()).isEqualTo(2);
        assertThat(calls.get()).isEqualTo(4);
    }

    @Test
    void givesUpWithAShortMessageInsteadOfAnHtmlPage() throws Exception {
        AtomicInteger calls = new AtomicInteger();
        var c = client(100, 200, "{}", calls);
        assertThatThrownBy(() -> c.inspect(new byte[]{1}, "a.pdf", "application/pdf"))
                .hasMessageStartingWith("HTTP 503: AI service is not available").hasMessageNotContaining("<");
        assertThat(calls.get()).isEqualTo(9); // first try + 8 waits
    }

    @Test
    void doesNotRetryA502BecauseTheModelMayAlreadyHaveBeenBilled() throws Exception {
        AtomicInteger calls = new AtomicInteger();
        var c = client(0, 502, "{\"detail\":\"Gemini returned HTTP 503: high demand\"}", calls);
        assertThatThrownBy(() -> c.inspect(new byte[]{1}, "a.pdf", "application/pdf"))
                .hasMessage("HTTP 502: Gemini returned HTTP 503: high demand");
        assertThat(calls.get()).isEqualTo(1);
    }

    private AiServiceClient raw(String contentType, String body) throws Exception {
        server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/v1/inspect", ex -> {
            byte[] b = body.getBytes(StandardCharsets.UTF_8);
            if (contentType != null) ex.getResponseHeaders().add("Content-Type", contentType);
            ex.sendResponseHeaders(200, b.length == 0 ? -1 : b.length);
            if (b.length > 0) ex.getResponseBody().write(b);
            ex.close();
        });
        server.start();
        return new AiServiceClient(new AppProperties(null, new AppProperties.Ai("http://127.0.0.1:" + server.getAddress().getPort(), "t", Duration.ofSeconds(10), 2),
                null, null, null, null));
    }

    @Test
    void readsJsonEvenWithoutAJsonContentType() throws Exception {
        assertThat(raw(null, "{\"kind\":\"IMAGE\",\"page_count\":1}").inspect(new byte[]{1}, "a.jpg", "image/jpeg").pageCount()).isEqualTo(1);
    }

    @Test
    void anEmptyOrCutOffReplyGivesAShortMessage() throws Exception {
        assertThatThrownBy(() -> raw(null, "").inspect(new byte[]{1}, "a.jpg", "image/jpeg"))
                .hasMessage("AI service sent an incomplete reply (0 bytes). Retry the page.");
        stop();
        assertThatThrownBy(() -> raw("application/json", "{\"kind\":\"IMA").inspect(new byte[]{1}, "a.jpg", "image/jpeg"))
                .hasMessageStartingWith("AI service sent an incomplete reply (12 bytes)");
    }
}
