package com.jpm.quotation;

import com.jpm.quotation.integration.FileStorage;
import org.junit.jupiter.api.Test;
import software.amazon.awssdk.core.ResponseBytes;
import software.amazon.awssdk.core.sync.RequestBody;
import software.amazon.awssdk.services.s3.S3Client;
import software.amazon.awssdk.services.s3.model.GetObjectRequest;
import software.amazon.awssdk.services.s3.model.GetObjectResponse;
import software.amazon.awssdk.services.s3.model.HeadObjectRequest;
import software.amazon.awssdk.services.s3.model.HeadObjectResponse;
import software.amazon.awssdk.services.s3.model.NoSuchKeyException;
import software.amazon.awssdk.services.s3.model.PutObjectRequest;
import software.amazon.awssdk.services.s3.model.PutObjectResponse;

import java.io.FileNotFoundException;
import java.lang.reflect.Constructor;
import java.lang.reflect.Proxy;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.function.Consumer;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/**
 * Tests S3FileStorage against an in-memory fake of the S3 client (a JDK proxy; Mockito cannot instrument the AWS interfaces on this JDK).
 * It checks what this class sends and how it reacts. It does NOT prove that a real Cloudflare R2 bucket works; that needs real credentials.
 */
class S3FileStorageTest {
    /** Minimal in-memory S3: remembers objects and every request that reached it. */
    static class FakeS3 {
        final Map<String, byte[]> objects = new HashMap<>();
        final List<PutObjectRequest> puts = new ArrayList<>();
        final S3Client client = (S3Client) Proxy.newProxyInstance(getClass().getClassLoader(), new Class<?>[]{S3Client.class}, (proxy, m, args) -> {
            switch (m.getName()) {
                case "putObject" -> {
                    PutObjectRequest r = (PutObjectRequest) args[0];
                    puts.add(r);
                    objects.put(r.bucket() + "/" + r.key(), ((RequestBody) args[1]).contentStreamProvider().newStream().readAllBytes());
                    return PutObjectResponse.builder().build();
                }
                case "getObjectAsBytes" -> {
                    GetObjectRequest r = args[0] instanceof GetObjectRequest g ? g : buildGet((Consumer<GetObjectRequest.Builder>) args[0]);
                    byte[] b = objects.get(r.bucket() + "/" + r.key());
                    if (b == null) throw NoSuchKeyException.builder().message("nope").build();
                    return ResponseBytes.fromByteArray(GetObjectResponse.builder().build(), b);
                }
                case "headObject" -> {
                    HeadObjectRequest r = (HeadObjectRequest) args[0];
                    if (!objects.containsKey(r.bucket() + "/" + r.key())) throw NoSuchKeyException.builder().message("nope").build();
                    return HeadObjectResponse.builder().build();
                }
                case "close" -> { return null; }
                default -> throw new UnsupportedOperationException(m.getName());
            }
        });

        private static GetObjectRequest buildGet(Consumer<GetObjectRequest.Builder> c) {
            GetObjectRequest.Builder b = GetObjectRequest.builder();
            c.accept(b);
            return b.build();
        }
    }

    private FileStorage make(S3Client c, String bucket) throws Exception {
        Constructor<?> k = Class.forName("com.jpm.quotation.integration.S3FileStorage").getDeclaredConstructor(S3Client.class, String.class);
        k.setAccessible(true);
        try { return (FileStorage) k.newInstance(c, bucket); }
        catch (java.lang.reflect.InvocationTargetException e) { throw (Exception) e.getCause(); }
    }

    @Test
    void putThenGetRoundTripsBytesWithBucketKeyAndContentType() throws Exception {
        FakeS3 s3 = new FakeS3();
        FileStorage st = make(s3.client, "jpm-scans");
        st.put("pages/7/1.jpg", new byte[]{1, 2, 3});
        assertThat(s3.puts).hasSize(1);
        assertThat(s3.puts.get(0).bucket()).isEqualTo("jpm-scans");
        assertThat(s3.puts.get(0).key()).isEqualTo("pages/7/1.jpg");
        assertThat(s3.puts.get(0).contentType()).isEqualTo("image/jpeg");
        assertThat(st.get("pages/7/1.jpg")).containsExactly(1, 2, 3);
        st.put("originals/1/a.pdf", new byte[]{4});
        assertThat(s3.puts.get(1).contentType()).isEqualTo("application/pdf");
    }

    @Test
    void missingKeyIsFileNotFoundAndExistsReflectsContents() throws Exception {
        FakeS3 s3 = new FakeS3();
        FileStorage st = make(s3.client, "b");
        assertThatThrownBy(() -> st.get("originals/1/missing.pdf")).isInstanceOf(FileNotFoundException.class);
        assertThat(st.exists("originals/1/x.pdf")).isFalse();
        st.put("originals/1/x.pdf", new byte[]{1});
        assertThat(st.exists("originals/1/x.pdf")).isTrue();
    }

    @Test
    void unsafeKeysAndMissingBucketAreRefusedBeforeAnyRequest() throws Exception {
        FakeS3 s3 = new FakeS3();
        FileStorage st = make(s3.client, "b");
        for (String bad : new String[]{"../secret", "/abs/path", "a/../../b", "a\\b"})
            assertThatThrownBy(() -> st.put(bad, new byte[0])).isInstanceOf(IllegalArgumentException.class);
        assertThat(s3.puts).isEmpty();
        assertThatThrownBy(() -> make(s3.client, " ")).isInstanceOf(IllegalStateException.class).hasMessageContaining("S3_BUCKET");
    }
}
