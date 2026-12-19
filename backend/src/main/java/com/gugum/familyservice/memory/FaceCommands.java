package com.gugum.familyservice.memory;

import com.gugum.familyservice.collection.RequestActor;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.context.event.EventListener;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

@Service
@Transactional
class FaceCommands {
    private final JdbcTemplate db;
    private final NamedParameterJdbcTemplate named;
    private final FaceAccess access;
    private final AnimalSuggestions suggestions;

    FaceCommands(JdbcTemplate db, FaceAccess access, AnimalSuggestions suggestions) {
        this.db = db;
        this.named = new NamedParameterJdbcTemplate(db);
        this.access = access;
        this.suggestions = suggestions;
    }

    void editGroup(long id, String person, GroupEdit edit, RequestActor actor) {
        var state = access.review(id, actor);
        if (state.revision() != edit.revision()) throw new StaleFaceException();
        if ((edit.name() == null) == (edit.personId() == null)) throw new InvalidFaceRequest();
        String category = requirePerson(id, person);
        if (edit.name() != null) {
            suggestions.invalidate(id, person);
            db.update(
                    "update face_people set name=?,placeholder=false where collection_id=? and"
                            + " id=?",
                    checkedName(edit.name()),
                    id,
                    person);
            advanceRevision(id);
            return;
        }

        requireCompatible(id, edit.personId(), category, person);
        merge(id, person, edit.personId());
    }

    void reviewSuggestion(long id, String person, SuggestionReview review, RequestActor actor) {
        var state = access.review(id, actor);
        if (state.revision() != review.revision()) throw new StaleFaceException();
        String target = review.targetId();
        suggestions.requireCurrent(id, person, target);
        requireCompatible(id, target, requirePerson(id, person), person);
        if (review.accept()) {
            merge(id, person, target);
        } else {
            suggestions.reject(id, person, target);
            advanceRevision(id);
        }
    }

    private void merge(long id, String person, String target) {
        suggestions.invalidate(id, person);
        suggestions.invalidate(id, target);
        // Both manual transfers and confirmations must break the worker's
        // matched_revision = -revision marker, even at the first assignment.
        db.update(
                """
                update face_observations set person_id=?,revision=revision+1,matched_revision=0,review_pending=false
                where collection_id=? and person_id=?
                """,
                target,
                id,
                person);
        referencesChanged(id);
    }

    private record CurrentFace(
            long revision, String person, String category, boolean pending, String asset) {}

    private CurrentFace requireCurrent(long id, String face, long revision) {
        var current =
                db
                        .query(
                                "select f.revision,f.person_id,f.category,"
                                        + FaceQueries.NEEDS_REVIEW
                                        + ",f.asset_id"
                                        + FaceQueries.ACTIVE
                                        + " and f.id=? for update",
                                (r, n) ->
                                        new CurrentFace(
                                                r.getLong(1),
                                                r.getString(2),
                                                r.getString(3),
                                                r.getBoolean(4),
                                                r.getString(5)),
                                id,
                                face)
                        .stream()
                        .findFirst()
                        .orElseThrow(FaceNotFound::new);
        if (current.revision() != revision) throw new StaleFaceException();
        return current;
    }

    void pair(long id, String face, FacePair pair, RequestActor actor) {
        var state = access.review(id, actor);
        if (state.revision() != pair.groupRevision()) throw new StaleFaceException();
        var first = requireCurrent(id, face, pair.revision());
        var second = requireCurrent(id, pair.otherFaceId(), pair.otherRevision());
        if (!first.pending() || !second.pending()) throw new StaleFaceException();
        if (first.asset().equals(second.asset()) || !first.category().equals(second.category()))
            throw new InvalidFaceRequest();

        String name = animalLabel(id, first.category());
        String target = UUID.randomUUID().toString();
        db.update(
                "insert into face_people(collection_id,id,name,category,placeholder) values(?,?,?,?,true)",
                id,
                target,
                name,
                first.category());
        invalidateReferences(id, first);
        invalidateReferences(id, second);
        assign(id, face, target);
        assign(id, pair.otherFaceId(), target);
        referencesChanged(id);
    }

    // Use the worker's first free label while holding the same collection lock.
    private String animalLabel(long id, String category) {
        String prefix =
                switch (category) {
                    case "bird" -> "Птах ";
                    case "cat" -> "Кіт ";
                    case "dog" -> "Собака ";
                    case "horse" -> "Кінь ";
                    case "sheep" -> "Вівця ";
                    case "cow" -> "Корова ";
                    case "elephant" -> "Слон ";
                    case "bear" -> "Ведмідь ";
                    case "zebra" -> "Зебра ";
                    case "giraffe" -> "Жирафа ";
                    default -> throw new InvalidFaceRequest();
                };
        var names =
                new HashSet<>(
                        db.queryForList(
                                "select name from face_people where collection_id=? and name like ?",
                                String.class,
                                id,
                                prefix + "%"));
        int number = 1;
        while (names.contains(prefix + number)) number++;
        return prefix + number;
    }

    private void invalidateReferences(long id, CurrentFace current) {
        suggestions.invalidate(id, current.person());
        // The removed example may have been the only evidence for this candidate.
        if (current.person() != null) {
            db.update(
                    "delete from face_candidates where collection_id=? and person_id=?",
                    id,
                    current.person());
        }
    }

    void decide(long id, String face, FaceDecision decision, RequestActor actor) {
        var state = access.review(id, actor);
        // Review membership can change without revising this face when another
        // photo is removed. Check the queue snapshot for all three decisions.
        if (decision.groupRevision() != null && decision.groupRevision() != state.revision())
            throw new StaleFaceException();
        var current = requireCurrent(id, face, decision.revision());
        invalidateReferences(id, current);
        if (decision.action() == FaceDecision.Action.DISMISS) {
            db.update("delete from face_observations where collection_id=? and id=?", id, face);
        } else {
            String target;
            if (decision.action() == FaceDecision.Action.NAME) {
                target = UUID.randomUUID().toString();
                db.update(
                        "insert into face_people(collection_id,id,name,category) values(?,?,?,?)",
                        id,
                        target,
                        checkedName(decision.name()),
                        current.category());
            } else {
                if (decision.groupRevision() == null) throw new InvalidFaceRequest();
                target = decision.personId();
                requireCompatible(id, target, current.category(), current.person());
                if (current.pending()
                        && db.queryForObject(
                                        "select count(*) from face_observations where collection_id=? and asset_id=? and person_id=?",
                                        Long.class,
                                        id,
                                        current.asset(),
                                        target)
                                != 0) throw new InvalidFaceRequest();
                suggestions.invalidate(id, target);
            }
            assign(id, face, target);
        }
        referencesChanged(id);
    }

    private void assign(long id, String face, String target) {
        db.update("delete from face_candidates where collection_id=? and face_id=?", id, face);
        db.update(
                """
update face_observations set person_id=?,suggested_person_id=null,review_pending=false,revision=revision+1,matched_revision=0
where collection_id=? and id=?
""",
                target,
                id,
                face);
    }

    private String checkedName(String name) {
        if (name == null || name.isBlank() || name.codePoints().anyMatch(Character::isISOControl))
            throw new InvalidFaceRequest();
        return name.strip();
    }

    private void requireCompatible(long id, String target, String category, String source) {
        if (target == null
                || target.isBlank()
                || target.equals(source)
                || !category.equals(requirePerson(id, target))) throw new InvalidFaceRequest();
    }

    private String requirePerson(long id, String person) {
        return db
                .queryForList(
                        "select f.category"
                                + FaceQueries.ACTIVE
                                + FaceQueries.VISIBLE_GROUP
                                + " and f.person_id=? limit 1",
                        String.class,
                        id,
                        person)
                .stream()
                .findFirst()
                .orElseThrow(FaceNotFound::new);
    }

    // Synchronous Spring Data event, published on save within the trash/restore transaction.
    @EventListener
    @Transactional(propagation = Propagation.MANDATORY)
    public void visibilityChanged(Memory.VisibilityChanged event) {
        lockCollection(event.collectionId());
        clearScans(event.collectionId(), List.of(event.memoryId()));
    }

    @Transactional(propagation = Propagation.MANDATORY)
    void lockCollection(long id) {
        db.queryForObject(
                "select id from memory_collections where id=? for update", Long.class, id);
    }

    @Transactional(propagation = Propagation.MANDATORY)
    void clearScans(long id, List<Long> memoryIds) {
        suggestions.invalidateMemories(id, memoryIds);
        var params = Map.of("collectionId", id, "ids", memoryIds);
        named.update(
                """
                delete from face_candidates where collection_id=:collectionId and person_id in (
                    select f.person_id from face_observations f join memory_assets a on a.id=f.asset_id
                    where f.collection_id=:collectionId and a.memory_id in (:ids))
                """,
                params);
        named.update(
                "update memory_assets set face_revision=face_revision+1 where memory_id in (:ids)",
                params);
        int removed =
                named.update(
                        """
                        delete from face_scans where collection_id=:collectionId and asset_id in
                            (select id from memory_assets where memory_id in (:ids))
                        """,
                        params);
        if (removed > 0) referencesChanged(id);
    }

    private void advanceRevision(long id) {
        db.update("update memory_collections set face_revision=face_revision+1 where id=?", id);
    }

    private void referencesChanged(long id) {
        advanceRevision(id);
        // V15–17 suggestions can still reference a group whose last member just moved.
        db.update(
                """
                update face_observations set suggested_person_id=null,revision=revision+1
                where collection_id=? and suggested_person_id is not null
                """,
                id);
        // V17 foreign keys remove candidates for deleted detections and empty targets.
        // Keep the rest of the queue available after each manual decision.
        db.update(
                """
                delete from face_people where collection_id=? and not exists
                    (select 1 from face_observations f where f.person_id=face_people.id)
                """,
                id);
    }
}
