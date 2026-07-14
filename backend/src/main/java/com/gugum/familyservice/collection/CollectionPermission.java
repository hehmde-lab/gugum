package com.gugum.familyservice.collection;

public enum CollectionPermission {
    VIEW,
    CONTRIBUTE;

    public boolean allowsContribution() {
        return this == CONTRIBUTE;
    }

    public boolean covers(CollectionPermission requested) {
        return this == CONTRIBUTE || this == requested;
    }
}
