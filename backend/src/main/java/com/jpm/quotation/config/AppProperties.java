package com.jpm.quotation.config;

import org.springframework.boot.context.properties.ConfigurationProperties;

import java.time.Duration;
import java.util.List;

/** All environment-driven settings. Secrets come only from environment variables. */
@ConfigurationProperties(prefix = "app")
public record AppProperties(Jwt jwt, Ai ai, Storage storage, Upload upload, Cors cors, Bootstrap bootstrap) {

    public record Jwt(String secret, Duration ttl) {}

    /** Python AI service connection (internal only). */
    public record Ai(String baseUrl, String internalToken, Duration timeout, int maxAttempts) {}

    /** type = local (default) or s3 (any S3-compatible store, e.g. Cloudflare R2). */
    public record Storage(String type, String localDir, S3 s3) {}

    public record S3(String endpoint, String bucket, String accessKey, String secretKey, String region) {}

    public record Upload(long maxBytes, List<String> allowedTypes) {}

    public record Cors(List<String> allowedOrigins) {}

    /** Optional first-admin creation. No default password exists. */
    public record Bootstrap(String adminUsername, String adminPassword) {}
}
