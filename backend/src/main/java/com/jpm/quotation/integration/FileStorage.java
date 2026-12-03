package com.jpm.quotation.integration;

import java.io.IOException;

/** Object-storage abstraction. LocalFileStorage is the default; an S3-compatible implementation can be added without touching callers. */
public interface FileStorage {
    void put(String key, byte[] data) throws IOException;

    byte[] get(String key) throws IOException;

    boolean exists(String key);
}
