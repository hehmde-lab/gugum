package com.gugum.familyservice.memory;

import com.gugum.familyservice.collection.CollectionAccessService;
import com.gugum.familyservice.collection.RequestActor;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

@Component
class FaceAccess {
    private final CollectionAccessService collections;
    private final JdbcTemplate db;

    FaceAccess(CollectionAccessService collections, JdbcTemplate db) {
        this.collections = collections;
        this.db = db;
    }

    record State(long generation, long revision) {}

    State read(long id, RequestActor actor) {
        collections.requireView(id, actor);
        return state(id, false);
    }

    // Review is shared with all viewers. It grants no rights to edit the underlying memory.
    State review(long id, RequestActor actor) {
        collections.requireView(id, actor);
        return state(id, true);
    }

    // All commands and worker commits serialize on this row before touching assets.
    private State state(long id, boolean lock) {
        return db.queryForObject(
                "select face_generation,face_revision from memory_collections where id=?"
                        + (lock ? " for update" : ""),
                (r, n) -> new State(r.getLong(1), r.getLong(2)),
                id);
    }
}
