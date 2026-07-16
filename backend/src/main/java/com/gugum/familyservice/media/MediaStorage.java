package com.gugum.familyservice.media;

import java.io.InputStream;

public interface MediaStorage {
    String createUploadUrl(String objectKey);
    String createViewUrl(String objectKey);
    String createDownloadUrl(String objectKey, String filename);
    InputStream open(String objectKey);
    void put(String objectKey, InputStream content, long sizeBytes, String contentType);
    StoredObject stat(String objectKey);
    void delete(String objectKey);

    record StoredObject(long sizeBytes, String contentType) { }
}
