package com.gugum.familyservice.media;

public interface MediaStorage {
    String createUploadUrl(String objectKey);
    String createDownloadUrl(String objectKey);
    StoredObject stat(String objectKey);

    record StoredObject(long sizeBytes, String contentType) { }
}
