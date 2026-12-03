package com.jpm.quotation.integration;

import com.jpm.quotation.config.AppProperties;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Component;
import software.amazon.awssdk.auth.credentials.AwsBasicCredentials;
import software.amazon.awssdk.auth.credentials.StaticCredentialsProvider;
import software.amazon.awssdk.core.sync.RequestBody;
import software.amazon.awssdk.http.urlconnection.UrlConnectionHttpClient;
import software.amazon.awssdk.regions.Region;
import software.amazon.awssdk.services.s3.S3Client;
import software.amazon.awssdk.services.s3.S3Configuration;
import software.amazon.awssdk.services.s3.model.HeadObjectRequest;
import software.amazon.awssdk.services.s3.model.NoSuchKeyException;
import software.amazon.awssdk.services.s3.model.PutObjectRequest;
import software.amazon.awssdk.services.s3.model.S3Exception;

import java.io.IOException;
import java.net.URI;

/**
 * S3-compatible object storage (Cloudflare R2, AWS S3, MinIO). Enabled with STORAGE_TYPE=s3.
 * The bucket is private; files are only ever served through the authenticated backend.
 */
@Component
@ConditionalOnProperty(name = "app.storage.type", havingValue = "s3")
public class S3FileStorage implements FileStorage {
    private final S3Client s3;
    private final String bucket;

    @org.springframework.beans.factory.annotation.Autowired
    public S3FileStorage(AppProperties props) {
        this(client(props.storage().s3()), props.storage().s3().bucket());
    }

    /** Visible for tests. */
    S3FileStorage(S3Client s3, String bucket) {
        if (bucket == null || bucket.isBlank()) throw new IllegalStateException("S3_BUCKET must be set when STORAGE_TYPE=s3");
        this.s3 = s3;
        this.bucket = bucket;
    }

    private static S3Client client(AppProperties.S3 c) {
        if (c == null || blank(c.endpoint()) || blank(c.accessKey()) || blank(c.secretKey()))
            throw new IllegalStateException("STORAGE_TYPE=s3 needs S3_ENDPOINT, S3_BUCKET, S3_ACCESS_KEY and S3_SECRET_KEY");
        return S3Client.builder()
                .endpointOverride(URI.create(c.endpoint()))
                .region(Region.of(blank(c.region()) ? "auto" : c.region()))
                .credentialsProvider(StaticCredentialsProvider.create(AwsBasicCredentials.create(c.accessKey(), c.secretKey())))
                .serviceConfiguration(S3Configuration.builder().pathStyleAccessEnabled(true).build())
                .httpClient(UrlConnectionHttpClient.create())
                .build();
    }

    private static boolean blank(String s) { return s == null || s.isBlank(); }

    /** Same rule as the local store: no absolute keys, no parent traversal. */
    private static String check(String key) {
        if (key == null || key.isBlank() || key.startsWith("/") || key.contains("..") || key.contains("\\"))
            throw new IllegalArgumentException("Invalid storage key");
        return key;
    }

    private static String contentType(String key) {
        String k = key.toLowerCase();
        return k.endsWith(".pdf") ? "application/pdf" : k.endsWith(".png") ? "image/png" : k.endsWith(".jpg") || k.endsWith(".jpeg") ? "image/jpeg" : "application/octet-stream";
    }

    @Override public void put(String key, byte[] data) throws IOException {
        try {
            s3.putObject(PutObjectRequest.builder().bucket(bucket).key(check(key)).contentType(contentType(key)).build(), RequestBody.fromBytes(data));
        } catch (S3Exception e) {
            throw new IOException("Could not store file: " + e.awsErrorDetails().errorMessage(), e);
        }
    }

    @Override public byte[] get(String key) throws IOException {
        try {
            return s3.getObjectAsBytes(b -> b.bucket(bucket).key(check(key))).asByteArray();
        } catch (NoSuchKeyException e) {
            throw new java.io.FileNotFoundException("No such file: " + key);
        } catch (S3Exception e) {
            throw new IOException("Could not read file: " + e.awsErrorDetails().errorMessage(), e);
        }
    }

    @Override public boolean exists(String key) {
        try {
            s3.headObject(HeadObjectRequest.builder().bucket(bucket).key(check(key)).build());
            return true;
        } catch (NoSuchKeyException e) {
            return false;
        } catch (S3Exception e) {
            if (e.statusCode() == 404) return false;
            throw e;
        }
    }
}
