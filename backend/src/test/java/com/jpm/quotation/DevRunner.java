package com.jpm.quotation;

import io.zonky.test.db.postgres.embedded.EmbeddedPostgres;
import org.springframework.boot.builder.SpringApplicationBuilder;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Primary;

import java.nio.file.Files;
import java.nio.file.Path;

/**
 * LOCAL DEVELOPMENT ONLY (test scope, never packaged). Starts the real Spring Boot app on an embedded PostgreSQL so the UI can be tried
 * on a machine without PostgreSQL or Docker.
 *
 *   default            talks to the real Python AI service at AI_SERVICE_URL (needs ANTHROPIC_API_KEY there for real extraction)
 *   DEV_FAKE_AI=1      replaces the AI service with FakeAiGateway test fixtures. Those pages are NOT read from your documents;
 *                      use it only to look at the review screen.
 *
 * Data persists in ./data/dev-pg and ./data/dev-storage (relative to the working directory).
 */
public class DevRunner {
    static class FakeAi {
        @Bean @Primary FakeAiGateway fakeAi() { return new FakeAiGateway(); }
    }

    public static void main(String[] args) throws Exception {
        Path root = Path.of(System.getProperty("dev.dir", "data")).toAbsolutePath();
        Files.createDirectories(root); Path pgDir = root.resolve("dev-pg");
        Path storage = Files.createDirectories(root.resolve("dev-storage"));
        EmbeddedPostgres pg = EmbeddedPostgres.builder().setPort(5433).setDataDirectory(pgDir).setCleanDataDirectory(false).start();
        Runtime.getRuntime().addShutdownHook(new Thread(() -> { try { pg.close(); } catch (Exception ignored) { } }));

        boolean fake = "1".equals(System.getenv("DEV_FAKE_AI"));
        var b = new SpringApplicationBuilder(fake ? new Class<?>[]{QuotationApplication.class, FakeAi.class} : new Class<?>[]{QuotationApplication.class});
        // System properties outrank application.yml (builder.properties() would be overridden by the yml placeholders)
        java.util.List.of(
                "spring.datasource.url=" + pg.getJdbcUrl("postgres", "postgres"),
                "spring.datasource.username=postgres", "spring.datasource.password=postgres",
                "app.jwt.secret=" + env("JWT_SECRET", "dev-only-secret-dev-only-secret-0123456789"),
                "app.bootstrap.admin-username=" + env("ADMIN_USERNAME", "admin"),
                "app.bootstrap.admin-password=" + env("ADMIN_PASSWORD", "Admin-Password-1"),
                "app.ai.internal-token=" + env("AI_INTERNAL_TOKEN", "dev-token"),
                "app.storage.local-dir=" + storage)
                .forEach(kv -> System.setProperty(kv.substring(0, kv.indexOf('=')), kv.substring(kv.indexOf('=') + 1)));
        b.run(args);
        System.out.println(fake ? "*** DEV_FAKE_AI=1: AI results are test fixtures, not read from your documents ***" : "AI service: real");
    }

    private static String env(String k, String d) { String v = System.getenv(k); return v == null || v.isBlank() ? d : v; }
}
