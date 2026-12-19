package com.gugum.familyservice.memory;

import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Component;

/** Stored suggestions are only meaningful while both groups retain their original evidence. */
@Component
class AnimalSuggestions {
    private final JdbcTemplate db;
    private final NamedParameterJdbcTemplate named;

    AnimalSuggestions(JdbcTemplate db) {
        this.db = db;
        this.named = new NamedParameterJdbcTemplate(db);
    }

    // Read and write paths share the same eligibility checks. The worker owns scoring.
    private static final String CURRENT =
            """
            select s.person_id,s.target_id,s.score from animal_group_suggestions s
            join face_people p on p.id=s.person_id and p.collection_id=s.collection_id
            join face_people t on t.id=s.target_id and t.collection_id=s.collection_id
            where s.collection_id=? and p.placeholder and t.placeholder
              and p.category=t.category and p.category<>'person'
              and not exists (select 1 from animal_group_rejections r
                  where r.collection_id=s.collection_id
                    and ((r.person_id=s.person_id and r.target_id=s.target_id)
                      or (r.person_id=s.target_id and r.target_id=s.person_id)))
              and not exists (select 1 from face_observations member_face
                  where member_face.collection_id=s.collection_id
                    and member_face.person_id in (s.person_id,s.target_id)
                    and not exists (select 1
            """
                    + FaceQueries.ACTIVE
                    + """
                      and f.id=member_face.id and f.appearance_embedding is not null
                      and f.revision>0 and f.matched_revision=-f.revision
                      and not exists (select 1 from face_observations other
                          where other.asset_id=f.asset_id and other.category=f.category and other.id<>f.id)))
            """;

    // Hidden singletons can occur on either side of a stored suggestion.
    // Rank inside the query so a match on a later page comes first.
    static final String PAIR_SCORE =
            "(select max(pair.score) from ("
                    + CURRENT
                    + " and (s.person_id=? or s.target_id=?)) pair"
                    + " where f.person_id in (pair.person_id,pair.target_id))";

    List<GroupSuggestion> visible(long collection, List<Person> people) {
        var ids = people.stream().map(Person::id).collect(Collectors.toSet());
        if (ids.size() < 2) return List.of();
        return db
                .query(
                        CURRENT + " order by s.score desc,s.person_id,s.target_id",
                        (r, n) ->
                                new GroupSuggestion(r.getString(1), r.getString(2), r.getDouble(3)),
                        collection,
                        collection)
                .stream()
                .filter(pair -> ids.contains(pair.personId()) && ids.contains(pair.targetId()))
                .toList();
    }

    void requireCurrent(long collection, String person, String target) {
        if (db.query(
                        CURRENT + " and s.person_id=? and s.target_id=?",
                        (r, n) -> r.getString(1),
                        collection,
                        collection,
                        person,
                        target)
                .isEmpty()) throw new FaceNotFound();
    }

    void reject(long collection, String person, String target) {
        db.update(
                """
                insert into animal_group_rejections(collection_id,person_id,target_id) values(?,?,?)
                """,
                collection,
                person,
                target);
        db.update(
                """
                delete from animal_group_suggestions
                where collection_id=? and person_id=? and target_id=?
                """,
                collection,
                person,
                target);
    }

    void invalidate(long collection, String person) {
        if (person == null) return;
        db.update(
                """
                delete from animal_group_suggestions
                where collection_id=? and (person_id=? or target_id=?)
                """,
                collection,
                person,
                person);
    }

    void invalidateMemories(long collection, List<Long> memories) {
        named.update(
                """
                delete from animal_group_suggestions
                where collection_id=:collection and exists (
                    select 1 from face_observations f join memory_assets a on a.id=f.asset_id
                    where a.memory_id in (:memories)
                      and f.person_id in (animal_group_suggestions.person_id,animal_group_suggestions.target_id))
                """,
                Map.of("collection", collection, "memories", memories));
    }
}
