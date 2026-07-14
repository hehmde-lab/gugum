package com.gugum.familyservice.media;

public interface MediaStorage {
    String createUploadUrl(String objectKey);
    String createViewUrl(String objectKey);
    String createDownloadUrl(String objectKey, String filename);
    StoredObject stat(String objectKey);
    void delete(String objectKey);

    record StoredObject(long sizeBytes, String contentType) { }
}
