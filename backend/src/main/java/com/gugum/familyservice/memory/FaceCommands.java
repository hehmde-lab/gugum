package com.gugum.familyservice.memory;

import com.gugum.familyservice.collection.RequestActor;
import java.util.Objects;
import java.util.UUID;
import org.springframework.context.event.EventListener;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

@Service
@Transactional
class FaceCommands {
    private final JdbcTemplate db;
    private final FaceAccess access;

    FaceCommands(JdbcTemplate db, FaceAccess access) {
        this.db = db;
        this.access = access;
    }

    private record SelectionState(long revision, String status, boolean previewReady) {}

    private SelectionState selection(long id, String asset) {
        return db
                .query(
                        """
            select a.face_revision,
                   case when s.status='QUEUED' and not s.expanded_consent then 'FAILED'
                        else coalesce(s.status,'AVAILABLE') end,
                   a.preview_status='READY' and a.preview_small_object_key is not null
                       and a.preview_medium_object_key is not null
            from memory_assets a join memories m on a.memory_id=m.id
            left join face_scans s on s.asset_id=a.id and s.collection_id=m.collection_id
            where m.collection_id=? and m.deleted_at is null and a.id=? and a.status='READY'
              and a.content_type like 'image/%'
            """,
                        (r, n) -> new SelectionState(r.getLong(1), r.getString(2), r.getBoolean(3)),
                        id,
                        asset)
                .stream()
                .findFirst()
                .orElseThrow(FaceNotFound::new);
    }

    void queue(long id, ScanSelection request, RequestActor actor) {
        var state = access.manage(id, actor, true);
        if (!request.detectPeopleAndAnimals()) throw new InvalidFaceRequest();
        if (state.generation() != request.generation() || (!state.enabled() && !request.enable()))
            throw new StaleFaceException();

        boolean reset = false;
        for (var photo : request.assets()) {
            var current = selection(id, photo.assetId());
            if (!current.previewReady()) throw new StaleFaceException();
            if (current.revision() != photo.revision()
                    || switch (current.status()) {
                        case "EXCLUDED" -> !photo.includeExcluded();
                        case "DONE" ->
                                !photo.rescan()
                                        || !Objects.equals(
                                                photo.resultRevision(), state.revision());
                        case "AVAILABLE", "FAILED" -> false;
                        default -> true;
                    }) throw new StaleFaceException();
            reset |= current.status().equals("DONE");
            replaceScan(id, photo.assetId(), "QUEUED");
        }
        if (reset) referencesChanged(id);
        if (!state.enabled())
            db.update("update memory_collections set face_enabled=true where id=?", id);
    }

    // Removing the previous row cascades to observations and rejections. Asset revisions
    // remain monotonic even when the owner excludes and re-includes the same asset.
    private void replaceScan(long id, String asset, String status) {
        db.update("delete from face_scans where collection_id=? and asset_id=?", id, asset);
        db.update("update memory_assets set face_revision=face_revision+1 where id=?", asset);
        db.update(
                """
            insert into face_scans(collection_id,asset_id,revision,status,expanded_consent)
            select ?,id,face_revision,?,? from memory_assets where id=?
            """,
                id,
                status,
                status.equals("QUEUED"),
                asset);
    }

    private record CurrentFace(long revision, String person, String suggestion, String category) {}

    void decide(long id, String face, FaceDecision decision, RequestActor actor) {
        access.manage(id, actor, true).requireEnabled();
        var current =
                db
                        .query(
                                """
            select f.revision,f.person_id,f.suggested_person_id,f.category
            from face_observations f join memory_assets a on a.id=f.asset_id
            join memories m on m.id=a.memory_id and m.collection_id=f.collection_id
            join face_scans s on s.asset_id=a.id and s.collection_id=f.collection_id
            where f.collection_id=? and f.id=? and m.deleted_at is null and a.status='READY'
              and s.status='DONE' and s.revision=a.face_revision
            for update
            """,
                                (r, n) ->
                                        new CurrentFace(
                                                r.getLong(1),
                                                r.getString(2),
                                                r.getString(3),
                                                r.getString(4)),
                                id,
                                face)
                        .stream()
                        .findFirst()
                        .orElseThrow(FaceNotFound::new);
        if (current.revision() != decision.revision()) throw new StaleFaceException();

        String target =
                switch (decision.action()) {
                    case CONFIRM -> {
                        if (!requirePerson(id, decision.personId()).equals(current.category()))
                            throw new InvalidFaceRequest();
                        yield decision.personId();
                    }
                    case NAME -> {
                        String name = decision.name();
                        if (name == null
                                || name.isBlank()
                                || name.codePoints().anyMatch(Character::isISOControl))
                            throw new InvalidFaceRequest();
                        String person = UUID.randomUUID().toString();
                        db.update(
                                "insert into face_people(collection_id,id,name,category) values(?,?,?,?)",
                                id,
                                person,
                                name.strip(),
                                current.category());
                        yield person;
                    }
                    case REJECT -> {
                        reject(id, face, decision);
                        yield null;
                    }
                    case UNLINK -> {
                        if (current.person() == null) throw new StaleFaceException();
                        yield null;
                    }
                    case DISMISS -> {
                        db.update(
                                "delete from face_observations where collection_id=? and id=?",
                                id,
                                face);
                        if (current.person() != null) referencesChanged(id);
                        else advanceRevision(id);
                        yield null;
                    }
                };
        if (decision.action() == FaceDecision.Action.DISMISS
                || decision.action() == FaceDecision.Action.REJECT) return;

        db.update("delete from face_candidates where face_id=?", face);
        String previous = current.person() != null ? current.person() : current.suggestion();
        if (previous != null && !previous.equals(target)) {
            db.update("insert into face_rejections(face_id,person_id) values(?,?)", face, previous);
        }
        if (target != null)
            db.update("delete from face_rejections where face_id=? and person_id=?", face, target);
        db.update(
                """
            update face_observations set person_id=?,suggested_person_id=null,revision=revision+1,matched_revision=-1
            where collection_id=? and id=?
            """,
                target,
                id,
                face);
        if (current.person() == null && target != null) {
            // An additional example preserves the remaining review queue. The next nightly
            // run compares unresolved observations against the newer reference set.
            advanceRevision(id);
        } else if (!Objects.equals(current.person(), target)) {
            referencesChanged(id);
        }
    }

    private void reject(long collection, String face, FaceDecision decision) {
        String person = decision.personId();
        if (person == null || person.isBlank()) throw new InvalidFaceRequest();
        int rejected =
                db.update(
                        """
            insert into face_rejections(face_id,person_id)
            select face_id,person_id from active_face_candidates
            where collection_id=? and face_id=? and person_id=?
            """,
                        collection,
                        face,
                        person);
        if (rejected != 1) throw new StaleFaceException();

        // Retain only current alternatives. Removing a competitor does not
        // upgrade any remaining candidate's confidence.
        db.update(
                """
            delete from face_candidates where face_id=?
              and (person_id=? or observation_revision<>?)
            """,
                face,
                person,
                decision.revision());
        db.update(
                "update face_candidates set observation_revision=observation_revision+1 where face_id=?",
                face);
        db.update(
                """
            update face_observations set suggested_person_id=null,revision=revision+1,matched_revision=-1
            where collection_id=? and id=?
            """,
                collection,
                face);
    }

    private String requirePerson(long id, String person) {
        return db
                .queryForList(
                        "select category from face_people where collection_id=? and id=?",
                        String.class,
                        id,
                        person)
                .stream()
                .findFirst()
                .orElseThrow(FaceNotFound::new);
    }

    void exclude(long id, String asset, RequestActor actor) {
        access.manage(id, actor, true).requireEnabled();
        selection(id, asset);
        replaceScan(id, asset, "EXCLUDED");
        referencesChanged(id);
    }

    void forget(long id, String person, RequestActor actor) {
        access.manage(id, actor, true).requireEnabled();
        requirePerson(id, person);
        var assets =
                db.queryForList(
                        """
            select distinct f.asset_id from face_observations f
            where f.collection_id=? and (f.person_id=? or exists
                (select 1 from active_face_candidates c where c.face_id=f.id and c.person_id=?))
            """,
                        String.class,
                        id,
                        person,
                        person);
        for (String asset : assets) replaceScan(id, asset, "EXCLUDED");
        referencesChanged(id);
    }

    void disable(long id, RequestActor actor) {
        access.manage(id, actor, true);
        db.update(
                """
            update memory_collections set face_generation=face_generation+1,face_revision=face_revision+1,
                face_enabled=false where id=?
            """,
                id);
        db.update("delete from face_scans where collection_id=?", id);
        db.update("delete from face_people where collection_id=?", id);
    }

    // Synchronous Spring Data event, published on save within the trash/restore transaction.
    @EventListener
    @Transactional(propagation = Propagation.MANDATORY)
    public void visibilityChanged(Memory.VisibilityChanged event) {
        long id = event.collectionId();
        db.queryForObject(
                "select id from memory_collections where id=? for update", Long.class, id);
        db.update(
                "update memory_assets set face_revision=face_revision+1 where memory_id=?",
                event.memoryId());
        int removed =
                db.update(
                        """
            delete from face_scans where collection_id=? and status<>'EXCLUDED' and asset_id in
                (select id from memory_assets where memory_id=?)
            """,
                        id,
                        event.memoryId());
        // An explicit exclusion survives recoverable deletion, even by another contributor.
        db.update(
                """
            update face_scans set revision=revision+1 where collection_id=? and status='EXCLUDED'
                and asset_id in (select id from memory_assets where memory_id=?)
            """,
                id,
                event.memoryId());
        if (removed > 0) referencesChanged(id);
    }

    private void advanceRevision(long id) {
        db.update("update memory_collections set face_revision=face_revision+1 where id=?", id);
    }

    private void referencesChanged(long id) {
        advanceRevision(id);
        db.update(
                """
            update face_observations set suggested_person_id=null,revision=revision+1
            where collection_id=? and (suggested_person_id is not null or
                exists (select 1 from face_candidates c where c.face_id=face_observations.id))
            """,
                id);
        db.update("delete from face_candidates where collection_id=?", id);
        db.update(
                """
            delete from face_people where collection_id=? and not exists
                (select 1 from face_observations f where f.person_id=face_people.id)
            """,
                id);
    }
}
