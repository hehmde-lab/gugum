package com.gugum.familyservice.memory;

import com.gugum.familyservice.collection.CollectionAccessService;
import com.gugum.familyservice.collection.RequestActor;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.stereotype.Component;

@Component
class FaceAccess {
    private final CollectionAccessService collections;
    private final JdbcTemplate db;

    FaceAccess(CollectionAccessService collections, JdbcTemplate db) {
        this.collections = collections;
        this.db = db;
    }

    record State(boolean enabled, long generation, long revision, boolean owner) {
        void requireEnabled() {
            if (!enabled) throw new StaleFaceException();
        }
    }

    State read(long id, RequestActor actor) {
        var collection = collections.requireView(id, actor);
        if (collection.isGlobal()) throw new AccessDeniedException("Private collection required");
        return state(id, collections.canManage(collection, actor), false);
    }

    State manage(long id, RequestActor actor, boolean lock) {
        if (collections.requireManage(id, actor).isGlobal())
            throw new AccessDeniedException("Private collection required");
        return state(id, true, lock);
    }

    // All commands and worker commits serialize on this row before touching assets.
    private State state(long id, boolean owner, boolean lock) {
        return db.queryForObject(
                "select face_enabled,face_generation,face_revision from memory_collections where id=?"
                        + (lock ? " for update" : ""),
                (r, n) -> new State(r.getBoolean(1), r.getLong(2), r.getLong(3), owner),
                id);
    }
}
