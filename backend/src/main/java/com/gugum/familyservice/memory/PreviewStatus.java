package com.gugum.familyservice.memory;

/** Lifecycle of server-generated browse media. Originals remain available when this fails. */
public enum PreviewStatus {
    NOT_REQUESTED, PENDING, PROCESSING, READY, FAILED
}
