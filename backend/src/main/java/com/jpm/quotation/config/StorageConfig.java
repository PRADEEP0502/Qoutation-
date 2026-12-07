package com.jpm.quotation.config;

import com.jpm.quotation.integration.FileStorage;
import com.jpm.quotation.integration.LocalFileStorage;
import com.jpm.quotation.integration.S3FileStorage;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

import java.io.IOException;

/**
 * Picks the file store from STORAGE_TYPE. The value is trimmed, unquoted and case-insensitive,
 * so a stray space or quote pasted into a hosting dashboard does not stop the app with an obscure error.
 */
@Configuration
public class StorageConfig {
    private static final Logger log = LoggerFactory.getLogger(StorageConfig.class);

    @Bean
    FileStorage fileStorage(AppProperties props) throws IOException {
        String type = normalize(props.storage() == null ? null : props.storage().type());
        return switch (type) {
            case "", "local" -> { log.info("File storage: local disk"); yield new LocalFileStorage(props); }
            case "s3" -> { log.info("File storage: S3 (Neon Object Storage / R2 / AWS)"); yield new S3FileStorage(props); }
            default -> throw new IllegalStateException("STORAGE_TYPE must be 'local' or 's3' but was '" + type + "'");
        };
    }

    static String normalize(String raw) {
        if (raw == null) return "";
        return raw.trim().replaceAll("^[\"']+|[\"']+$", "").trim().toLowerCase(java.util.Locale.ROOT);
    }
}
