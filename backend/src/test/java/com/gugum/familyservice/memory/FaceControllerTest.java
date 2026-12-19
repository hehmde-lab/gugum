package com.gugum.familyservice.memory;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.gugum.familyservice.collection.RequestActor;
import com.gugum.familyservice.media.MediaStorage;
import com.gugum.familyservice.security.UserRole;
import java.sql.Timestamp;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.test.context.support.WithMockUser;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

@SpringBootTest(
        properties = "spring.datasource.url=jdbc:h2:mem:faces;DB_CLOSE_DELAY=-1;MODE=PostgreSQL")
@AutoConfigureMockMvc
@ActiveProfiles("test")
@WithMockUser(username = "family@example.org", roles = "MEMBER")
class FaceControllerTest {
    @Autowired MockMvc mvc;
    @Autowired ObjectMapper json;
    @Autowired JdbcTemplate db;
    @Autowired MemoryRepository memories;
    @Autowired FaceQueries queries;
    @MockitoBean MediaStorage storage;
    // Fixtures provide ready previews. A scheduled backfill against the shared test
    // database would otherwise open unrelated files on the mock while it is stubbed.
    @MockitoBean MediaPreviewService previews;

    private long id;
    private long memory;
    private String path;
    private final String asset = UUID.randomUUID().toString();
    private final String other = UUID.randomUUID().toString();
    private final String face = UUID.randomUUID().toString();

    @BeforeEach
    void setup() throws Exception {
        when(storage.createViewUrl(anyString())).thenReturn("signed-preview");
        id = created("/api/collections", "{\"name\":\"" + asset + "\"}");
        path = "/api/collections/" + id;
        memory = created(path + "/memories", "{\"title\":\"Summer\",\"albumId\":0}");
        image(asset);
        image(other);
    }

    private long created(String url, String body) throws Exception {
        var response =
                mvc.perform(post(url).contentType(MediaType.APPLICATION_JSON).content(body))
                        .andExpect(status().isCreated())
                        .andReturn()
                        .getResponse();
        return json.readTree(response.getContentAsByteArray()).get("id").asLong();
    }

    private void image(String key) {
        db.update(
                """
insert into memory_assets(id,memory_id,object_key,original_filename,content_type,expected_size_bytes,
    status,preview_status,preview_small_object_key,preview_medium_object_key)
values(?,?,?,'image','image/jpeg',100,'READY','READY','small','medium')
""",
                key,
                memory,
                key);
    }

    private String group(String category, String name, boolean placeholder) {
        String person = UUID.randomUUID().toString();
        db.update(
                "insert into face_people(collection_id,id,category,name,placeholder)"
                        + " values(?,?,?,?,?)",
                id,
                person,
                category,
                name,
                placeholder);
        return person;
    }

    private void scan(String key, String observation, String category, String person) {
        db.update(
                "insert into face_scans(collection_id,asset_id,status,revision)"
                        + " values(?,?,'DONE',0)",
                id,
                key);
        db.update(
                """
insert into face_observations(collection_id,id,asset_id,x,y,w,h,model,category,person_id)
values(?,?,?,0.2,0.2,0.3,0.3,'model',?,?)
""",
                id,
                observation,
                key,
                category,
                person);
    }

    private int count(String table) {
        return db.queryForObject(
                "select count(*) from " + table + " where collection_id=?", Integer.class, id);
    }

    private void pending(String key, String observation, String category) {
        scan(key, observation, category, null);
        db.update(
                """
                update face_observations set review_pending=true,revision=1,matched_revision=-1,
                    appearance_model='model',appearance_embedding=? where id=?
                """,
                new byte[] {1},
                observation);
    }

    private void candidate(String observation, String person, int position) {
        db.update(
                """
                insert into face_candidates(collection_id,face_id,person_id,category,position_index,level,observation_revision)
                select collection_id,id,?,category,?,'UNCERTAIN',revision from face_observations where id=?
                """,
                person,
                position,
                observation);
    }

    private MockHttpServletRequestBuilder edit(String person, Map<String, ?> body)
            throws Exception {
        return put(path + "/people/" + person)
                .contentType(MediaType.APPLICATION_JSON)
                .content(json.writeValueAsBytes(body));
    }

    private MockHttpServletRequestBuilder decide(String observation, Map<String, ?> body)
            throws Exception {
        return put(path + "/faces/" + observation + "/decision")
                .contentType(MediaType.APPLICATION_JSON)
                .content(json.writeValueAsBytes(body));
    }

    private void grant(String email, String permission) {
        db.update(
                "insert into collection_access_grants(collection_id,user_email,permission)"
                        + " values(?,?,?)",
                id,
                email,
                permission);
    }

    @Test
    void viewerReviewsAndNamesAnEntirePetGroupWithoutMediaWriteAccess() throws Exception {
        String dog = group("dog", "Собака 1", true);
        scan(asset, face, "dog", dog);
        scan(other, UUID.randomUUID().toString(), "dog", dog);
        grant("guest@example.org", "VIEW");
        var viewer = user("guest@example.org").roles("MEMBER");
        mvc.perform(get(path + "/people?albumId=0").with(viewer))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.enabled").value(true))
                .andExpect(jsonPath("$.pending").value(1))
                .andExpect(jsonPath("$.people[0].placeholder").value(true))
                .andExpect(jsonPath("$.people[0].count").value(2))
                .andExpect(jsonPath("$.categories.length()").value(1))
                .andExpect(jsonPath("$.categories[0].id").value("category:animal"));
        String review = path + "/face-reviews?personId=" + dog;
        mvc.perform(get(review).with(viewer))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.total").value(2))
                .andExpect(jsonPath("$.items[0].previewUrl").value("signed-preview"))
                .andExpect(jsonPath("$.items[0].embedding").doesNotExist());
        mvc.perform(get(review + "&page=1").with(viewer)).andExpect(jsonPath("$.items").isEmpty());
        mvc.perform(get(review + "&albumId=999999").with(viewer))
                .andExpect(jsonPath("$.total").value(0));

        mvc.perform(edit(dog, Map.of("revision", 0, "name", " Рекс ")).with(viewer))
                .andExpect(status().isNoContent());
        mvc.perform(edit(dog, Map.of("revision", 0, "name", "Other")).with(viewer))
                .andExpect(status().isConflict());
        mvc.perform(get(path + "/people").with(viewer))
                .andExpect(jsonPath("$.people[0].placeholder").value(false))
                .andExpect(jsonPath("$.pending").value(0));
        for (String key : new String[] {asset, other}) {
            mvc.perform(get(path + "/face-tags").param("assetId", key).with(viewer))
                    .andExpect(jsonPath("$[0].person.name").value("Рекс"))
                    .andExpect(jsonPath("$[0].person.id").value(dog));
        }
        mvc.perform(delete(path + "/memories/" + memory).with(viewer))
                .andExpect(status().isForbidden());
        mvc.perform(get(path + "/memories/previews?personId=category:dog"))
                .andExpect(status().isBadRequest());
        mvc.perform(get(path + "/memories/previews?personId=category:animal"))
                .andExpect(jsonPath("$.totalItems").value(2));
    }

    private long matchedRevision(String observation) {
        return db.queryForObject(
                "select matched_revision from face_observations where id=?",
                Long.class,
                observation);
    }

    @Test
    void viewerComparesPendingPetsWithStoredMatchesFirstAcrossPages() throws Exception {
        String source = group("dog", "Собака 1", true);
        String target = group("dog", "Собака 2", true);
        String ranked = UUID.randomUUID().toString();
        scan(asset, face, "dog", source);
        pending(other, UUID.randomUUID().toString(), "cat");
        for (int i = 0; i < 36; i++) {
            String photo = UUID.randomUUID().toString();
            image(photo);
            pending(photo, UUID.randomUUID().toString(), "dog");
        }
        String match = UUID.randomUUID().toString();
        image(match);
        scan(match, ranked, "dog", target);
        db.update(
                """
                update face_observations set revision=1,appearance_model='model',appearance_embedding=?
                where collection_id=?
                """,
                new byte[] {1},
                id);
        db.update(
                "insert into animal_group_suggestions(collection_id,person_id,target_id,score) values(?,?,?,0.86)",
                id,
                target,
                source);
        String url = path + "/faces/" + face + "/pair";
        grant("viewer@example.org", "VIEW");
        var viewer = user("viewer@example.org").roles("MEMBER");
        mvc.perform(get(url).with(user("outsider@example.org").roles("OWNER")))
                .andExpect(status().isForbidden());
        verify(storage, never()).createViewUrl(anyString());
        mvc.perform(get(url).with(viewer))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.total").value(37))
                .andExpect(jsonPath("$.hasMore").value(true))
                .andExpect(jsonPath("$.items[0].id").value(ranked))
                .andExpect(jsonPath("$.items[0].previewUrl").value("signed-preview"));
        mvc.perform(get(url + "?page=1").with(viewer))
                .andExpect(jsonPath("$.items.length()").value(1))
                .andExpect(jsonPath("$.hasMore").value(false));
        db.update("update face_people set placeholder=false where id=?", source);
        mvc.perform(get(url).with(viewer)).andExpect(status().isNotFound());
    }

    private MockHttpServletRequestBuilder pair(
            String second, int revision, int otherRevision, int groupRevision) throws Exception {
        return put(path + "/faces/" + face + "/pair")
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                        json.writeValueAsBytes(
                                Map.of(
                                        "revision",
                                        revision,
                                        "groupRevision",
                                        groupRevision,
                                        "otherFaceId",
                                        second,
                                        "otherRevision",
                                        otherRevision)));
    }

    @Test
    void viewerPairsAnAutomaticSingletonAndAnUnassignedAnimalWithoutNamingThem() throws Exception {
        String singleton = group("dog", "Собака 1", true);
        String second = UUID.randomUUID().toString();
        scan(asset, face, "dog", singleton);
        db.update("update face_observations set revision=1 where id=?", face);
        pending(other, second, "dog");
        candidate(second, singleton, 1);
        grant("viewer@example.org", "VIEW");
        var viewer = user("viewer@example.org").roles("MEMBER");
        mvc.perform(pair(second, 1, 1, 0).with(viewer)).andExpect(status().isNoContent());
        mvc.perform(pair(second, 1, 1, 0).with(viewer)).andExpect(status().isConflict());
        mvc.perform(get(path + "/people").with(viewer))
                .andExpect(jsonPath("$.revision").value(1))
                .andExpect(jsonPath("$.reviewCount").value(0))
                .andExpect(jsonPath("$.people.length()").value(1))
                .andExpect(jsonPath("$.people[0].name").value("Собака 2"))
                .andExpect(jsonPath("$.people[0].placeholder").value(true))
                .andExpect(jsonPath("$.people[0].count").value(2));
        assertThat(count("face_people")).isOne();
        assertThat(count("face_candidates")).isZero();
        assertThat(matchedRevision(face)).isZero();
        assertThat(matchedRevision(second)).isZero();
        mvc.perform(decide(second, Map.of("action", "DISMISS", "revision", 2)))
                .andExpect(status().isNoContent());
        mvc.perform(get(path + "/people"))
                .andExpect(jsonPath("$.reviewCount").value(0))
                .andExpect(jsonPath("$.people[0].count").value(1));
    }

    @Test
    void pairingChecksBothRevisionsAndTheActiveQueueBeforeChangingEitherAnimal() throws Exception {
        String second = UUID.randomUUID().toString();
        pending(asset, face, "cat");
        pending(other, second, "cat");
        mvc.perform(pair(second, 1, 1, 0).with(user("outsider@example.org").roles("OWNER")))
                .andExpect(status().isForbidden());
        mvc.perform(pair(second, 0, 1, 0)).andExpect(status().isConflict());
        mvc.perform(pair(second, 1, 0, 0)).andExpect(status().isConflict());
        mvc.perform(pair(second, 1, 1, 1)).andExpect(status().isConflict());
        mvc.perform(pair(face, 1, 1, 0)).andExpect(status().isBadRequest());
        db.update("update face_observations set asset_id=? where id=?", asset, second);
        mvc.perform(pair(second, 1, 1, 0)).andExpect(status().isBadRequest());
        db.update(
                "update face_observations set asset_id=?,category='dog' where id=?", other, second);
        mvc.perform(pair(second, 1, 1, 0)).andExpect(status().isBadRequest());
        db.update("update face_observations set category='person' where collection_id=?", id);
        mvc.perform(pair(second, 1, 1, 0)).andExpect(status().isBadRequest());
        db.update("update face_observations set category='cat' where collection_id=?", id);
        db.update("update memory_assets set face_revision=1 where id=?", other);
        mvc.perform(pair(second, 1, 1, 0)).andExpect(status().isNotFound());
        db.update("update memory_assets set face_revision=0 where id=?", other);
        assertThat(count("face_people")).isZero();
        mvc.perform(get(path + "/people"))
                .andExpect(jsonPath("$.revision").value(0))
                .andExpect(jsonPath("$.reviewCount").value(2));
        mvc.perform(decide(second, Map.of("action", "NAME", "name", "Рижик", "revision", 1)))
                .andExpect(status().isNoContent());
        mvc.perform(pair(second, 1, 2, 1)).andExpect(status().isConflict());
        mvc.perform(get(path + "/people"))
                .andExpect(jsonPath("$.revision").value(1))
                .andExpect(jsonPath("$.reviewCount").value(1))
                .andExpect(jsonPath("$.people[0].name").value("Рижик"));
    }

    @Test
    void pairingNeverUsesAnAnimalFromAnotherCollection() throws Exception {
        pending(asset, face, "cat");
        long original = id;
        id = created("/api/collections", "{\"name\":\"Other\"}");
        memory =
                created(
                        "/api/collections/" + id + "/memories",
                        "{\"title\":\"Trip\",\"albumId\":0}");
        String foreignAsset = UUID.randomUUID().toString();
        String foreignFace = UUID.randomUUID().toString();
        image(foreignAsset);
        pending(foreignAsset, foreignFace, "cat");
        mvc.perform(pair(foreignFace, 1, 1, 0)).andExpect(status().isNotFound());
        assertThat(count("face_people")).isZero();
        id = original;
        assertThat(count("face_people")).isZero();
        assertThat(matchedRevision(face)).isEqualTo(-1);
        assertThat(matchedRevision(foreignFace)).isEqualTo(-1);
    }

    private record SuggestedPair(String person, String target) {}

    private SuggestedPair suggestDogs() {
        String person = group("dog", "Собака 1", true);
        String target = group("dog", "Собака 2", true);
        scan(asset, face, "dog", person);
        scan(other, UUID.randomUUID().toString(), "dog", target);
        for (String group : List.of(person, target)) {
            var key = UUID.randomUUID().toString();
            image(key);
            scan(key, UUID.randomUUID().toString(), "dog", group);
        }
        db.update(
                """
                update face_observations set revision=1,appearance_model='model',appearance_embedding=?
                where collection_id=?
                """,
                new byte[] {1},
                id);
        db.update(
                """
                insert into animal_group_suggestions(collection_id,person_id,target_id,score)
                values(?,?,?,0.86)
                """,
                id,
                person,
                target);
        return new SuggestedPair(person, target);
    }

    private MockHttpServletRequestBuilder review(SuggestedPair pair, int revision, boolean accept)
            throws Exception {
        return put(path + "/people/" + pair.person() + "/suggestion")
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                        json.writeValueAsBytes(
                                Map.of(
                                        "revision",
                                        revision,
                                        "targetId",
                                        pair.target(),
                                        "accept",
                                        accept)));
    }

    @Test
    void viewersCanAcceptCurrentSuggestionsForVisibleAnimalGroups() throws Exception {
        var pair = suggestDogs();
        grant("viewer@example.org", "VIEW");
        var viewer = user("viewer@example.org").roles("MEMBER");
        mvc.perform(get(path + "/people?albumId=0").with(viewer))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.suggestions.length()").value(1))
                .andExpect(jsonPath("$.suggestions[0].personId").value(pair.person()))
                .andExpect(jsonPath("$.suggestions[0].targetId").value(pair.target()))
                .andExpect(jsonPath("$.suggestions[0].score").value(0.86))
                .andExpect(jsonPath("$.suggestions[0].embedding").doesNotExist());
        mvc.perform(get(path + "/people?albumId=999999").with(viewer))
                .andExpect(jsonPath("$.suggestions").isEmpty());
        mvc.perform(review(pair, 1, true).with(viewer)).andExpect(status().isConflict());
        mvc.perform(review(pair, 0, true).with(viewer)).andExpect(status().isNoContent());
        mvc.perform(review(pair, 0, true).with(viewer)).andExpect(status().isConflict());
        mvc.perform(get(path + "/people"))
                .andExpect(jsonPath("$.revision").value(1))
                .andExpect(jsonPath("$.people.length()").value(1))
                .andExpect(jsonPath("$.people[0].id").value(pair.target()))
                .andExpect(jsonPath("$.people[0].count").value(4))
                .andExpect(jsonPath("$.suggestions").isEmpty());
        assertThat(matchedRevision(face)).isZero();
        assertThat(count("animal_group_suggestions")).isZero();
    }

    @Test
    void rejectionKeepsBothGroupsAndBlocksReplayInEitherDirection() throws Exception {
        var pair = suggestDogs();
        mvc.perform(review(pair, 0, false)).andExpect(status().isNoContent());
        assertThat(count("face_people")).isEqualTo(2);
        assertThat(count("animal_group_rejections")).isOne();
        assertThat(count("animal_group_suggestions")).isZero();
        db.update(
                "insert into animal_group_suggestions(collection_id,person_id,target_id,score) values(?,?,?,0.86)",
                id,
                pair.target(),
                pair.person());
        mvc.perform(get(path + "/people"))
                .andExpect(jsonPath("$.revision").value(1))
                .andExpect(jsonPath("$.suggestions").isEmpty());
        mvc.perform(review(new SuggestedPair(pair.target(), pair.person()), 1, true))
                .andExpect(status().isNotFound());
        assertThat(count("face_people")).isEqualTo(2);
    }

    @Test
    void inaccessibleOrForgedSuggestionsCannotChangeMembership() throws Exception {
        var pair = suggestDogs();
        var outsider = user("outsider@example.org").roles("OWNER");
        mvc.perform(get(path + "/people").with(outsider)).andExpect(status().isForbidden());
        for (boolean accept : new boolean[] {true, false}) {
            mvc.perform(review(pair, 0, accept).with(outsider)).andExpect(status().isForbidden());
            mvc.perform(review(new SuggestedPair(pair.target(), pair.person()), 0, accept))
                    .andExpect(status().isNotFound());
        }
        String original = path;
        path = "/api/collections/" + created("/api/collections", "{\"name\":\"Other\"}");
        mvc.perform(review(pair, 0, true)).andExpect(status().isNotFound());
        path = original;
        assertThat(count("animal_group_suggestions")).isOne();
        assertThat(count("animal_group_rejections")).isZero();
        assertThat(count("face_people")).isEqualTo(2);
        mvc.perform(get(path + "/people")).andExpect(jsonPath("$.revision").value(0));
    }

    @Test
    void staleOrExpiredEvidenceCannotBeAcceptedAndNamingRetiresTheSuggestion() throws Exception {
        var pair = suggestDogs();
        db.update("update memory_assets set face_revision=1 where id=?", asset);
        mvc.perform(get(path + "/people")).andExpect(jsonPath("$.suggestions").isEmpty());
        mvc.perform(review(pair, 0, true)).andExpect(status().isNotFound());
        db.update("update memory_assets set face_revision=0 where id=?", asset);
        db.update(
                "update face_observations set appearance_embedding=null,appearance_model=null where id=?",
                face);
        mvc.perform(get(path + "/people")).andExpect(jsonPath("$.suggestions").isEmpty());
        mvc.perform(review(pair, 0, true)).andExpect(status().isNotFound());
        mvc.perform(edit(pair.target(), Map.of("revision", 0, "name", "Рекс")))
                .andExpect(status().isNoContent());
        assertThat(count("animal_group_suggestions")).isZero();
        assertThat(count("face_people")).isEqualTo(2);
    }

    @Test
    void trashInvalidatesSuggestionsEvenWhenBothGroupsSurvive() throws Exception {
        var pair = suggestDogs();
        long removed = memory;
        memory = created(path + "/memories", "{\"title\":\"Winter\",\"albumId\":0}");
        for (String person : List.of(pair.person(), pair.target())) {
            String key = UUID.randomUUID().toString();
            image(key);
            scan(key, UUID.randomUUID().toString(), "dog", person);
        }
        mvc.perform(delete(path + "/memories/" + removed)).andExpect(status().isNoContent());
        assertThat(count("animal_group_suggestions")).isZero();
        assertThat(count("face_people")).isEqualTo(2);
    }

    @Test
    void internalSingletonsAreUnassignedAndOnlyVisibleGroupsCanReceiveThem() throws Exception {
        String source = group("person", "Людина 1", true);
        String hidden = group("person", "Людина 2", true);
        String target = group("person", "Олена", false);
        var legacy = UUID.randomUUID().toString();
        scan(asset, face, "person", source);
        scan(other, legacy, "person", hidden);
        String key = UUID.randomUUID().toString();
        image(key);
        scan(key, UUID.randomUUID().toString(), "person", target);
        db.update(
                "update face_observations set revision=1,embedding=? where collection_id=?",
                new byte[] {1},
                id);
        db.update("update face_observations set review_pending=true where id=?", face);
        candidate(face, hidden, 1);
        candidate(face, target, 2);
        mvc.perform(get(path + "/people"))
                .andExpect(jsonPath("$.reviewCount").value(2))
                .andExpect(jsonPath("$.pending").value(0))
                .andExpect(jsonPath("$.people.length()").value(1))
                .andExpect(jsonPath("$.people[0].id").value(target));
        mvc.perform(get(path + "/face-tags?assetId=" + asset))
                .andExpect(jsonPath("$[0].person").doesNotExist())
                .andExpect(jsonPath("$[0].candidates.length()").value(1))
                .andExpect(jsonPath("$[0].candidates[0].id").value(target));
        mvc.perform(get(path + "/face-reviews?pending=true"))
                .andExpect(jsonPath("$.total").value(2))
                .andExpect(jsonPath("$.items[0].person").doesNotExist())
                .andExpect(jsonPath("$.items[1].person").doesNotExist());
        mvc.perform(get(path + "/face-reviews?personId=" + hidden))
                .andExpect(status().isNotFound());
        mvc.perform(get(path + "/memories/previews?personId=" + hidden))
                .andExpect(jsonPath("$.totalItems").value(0));
        mvc.perform(edit(hidden, Map.of("revision", 0, "name", "Анна")))
                .andExpect(status().isNotFound());
        var invalid =
                Map.of("action", "CONFIRM", "revision", 1, "personId", hidden, "groupRevision", 0);
        mvc.perform(decide(face, invalid)).andExpect(status().isNotFound());
        var confirm =
                Map.of("action", "CONFIRM", "revision", 1, "personId", target, "groupRevision", 0);
        mvc.perform(decide(face, confirm)).andExpect(status().isNoContent());
        mvc.perform(decide(face, confirm)).andExpect(status().isConflict());
        assertThat(count("face_people")).isEqualTo(2);
        assertThat(count("face_candidates")).isZero();
        mvc.perform(decide(legacy, Map.of("action", "NAME", "revision", 1, "name", "Анна")))
                .andExpect(status().isNoContent());
        assertThat(count("face_people")).isEqualTo(2);
        mvc.perform(get(path + "/people"))
                .andExpect(jsonPath("$.reviewCount").value(0))
                .andExpect(jsonPath("$.people.length()").value(2));
    }

    @Test
    void placeholderVisibilityFollowsActiveMembershipAcrossPhotosAndManualDecisions()
            throws Exception {
        var group = group("dog", "Собака 1", true);
        scan(asset, face, "dog", group);
        long removed = memory;
        memory = created(path + "/memories", "{\"title\":\"Winter\",\"albumId\":0}");
        var second = UUID.randomUUID().toString();
        var key = UUID.randomUUID().toString();
        image(key);
        scan(key, second, "dog", group);
        db.update(
                "update face_observations set revision=1,review_pending=true where collection_id=?",
                id);
        mvc.perform(get(path + "/people"))
                .andExpect(jsonPath("$.reviewCount").value(0))
                .andExpect(jsonPath("$.people[0].count").value(2));
        db.update("update memory_assets set face_revision=1 where id=?", asset);
        mvc.perform(get(path + "/people"))
                .andExpect(jsonPath("$.reviewCount").value(1))
                .andExpect(jsonPath("$.people").isEmpty());
        db.update("update memory_assets set face_revision=0 where id=?", asset);
        db.update("update face_observations set review_pending=false where collection_id=?", id);
        mvc.perform(delete(path + "/memories/" + removed)).andExpect(status().isNoContent());
        mvc.perform(get(path + "/face-reviews?pending=true"))
                .andExpect(jsonPath("$.total").value(1))
                .andExpect(jsonPath("$.items[0].id").value(second));
        var dismiss = Map.of("action", "DISMISS", "revision", 1, "groupRevision", 0);
        var name = Map.of("action", "NAME", "revision", 1, "groupRevision", 0, "name", "Рекс");
        mvc.perform(decide(second, dismiss)).andExpect(status().isConflict());
        mvc.perform(decide(second, name)).andExpect(status().isConflict());
        db.update("update face_observations set matched_revision=0 where id=?", second);
        mvc.perform(get(path + "/people"))
                .andExpect(jsonPath("$.reviewCount").value(0))
                .andExpect(jsonPath("$.people[0].id").value(group));
    }

    @Test
    void singletonAnimalsCannotBeMergedThroughHiddenSuggestions() throws Exception {
        var pair = suggestDogs();
        db.update("delete from face_observations where person_id=? and id<>?", pair.person(), face);
        mvc.perform(get(path + "/people"))
                .andExpect(jsonPath("$.reviewCount").value(1))
                .andExpect(jsonPath("$.suggestions").isEmpty());
        mvc.perform(review(pair, 0, true)).andExpect(status().isNotFound());
        mvc.perform(decide(face, Map.of("action", "DISMISS", "revision", 1)))
                .andExpect(status().isNoContent());
        assertThat(count("face_people")).isOne();
        assertThat(count("animal_group_suggestions")).isZero();
    }

    @Test
    void viewerReviewsRankedPeopleAndOtherDetectionsKeepTheirSuggestions() throws Exception {
        grant("guest@example.org", "VIEW");
        var viewer = user("guest@example.org").roles("MEMBER");
        var first = group("person", "Олена", false);
        var second = group("person", "Людина 1", true);
        for (String person : List.of(first, second)) {
            String key = UUID.randomUUID().toString();
            image(key);
            scan(key, UUID.randomUUID().toString(), "person", person);
        }
        pending(asset, face, "person");
        candidate(face, second, 2);
        candidate(face, first, 1);
        String queue = path + "/face-reviews?pending=true";
        mvc.perform(get(path + "/people?albumId=999999").with(viewer))
                .andExpect(jsonPath("$.people").isEmpty())
                .andExpect(jsonPath("$.reviewCount").value(1));
        mvc.perform(get(queue).with(viewer))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.revision").value(0))
                .andExpect(jsonPath("$.total").value(1))
                .andExpect(jsonPath("$.items[0].id").value(face))
                .andExpect(jsonPath("$.items[0].person").doesNotExist())
                .andExpect(jsonPath("$.items[0].candidates[0].id").value(first))
                .andExpect(jsonPath("$.items[0].candidates[1].id").value(second))
                .andExpect(
                        jsonPath("$.items[0].candidates[0].portrait.previewUrl")
                                .value("signed-preview"))
                .andExpect(jsonPath("$.items[0].candidates[0].embedding").doesNotExist())
                .andExpect(jsonPath("$.items[0].appearanceEmbedding").doesNotExist());
        mvc.perform(get(queue + "&page=1")).andExpect(jsonPath("$.items").isEmpty());
        mvc.perform(get(queue + "&albumId=0")).andExpect(status().isBadRequest());
        mvc.perform(get(queue + "&personId=" + first)).andExpect(status().isBadRequest());
        var next = UUID.randomUUID().toString();
        pending(other, next, "person");
        candidate(next, first, 1);
        var decision =
                Map.of("action", "CONFIRM", "revision", 1, "personId", first, "groupRevision", 0);
        mvc.perform(decide(face, decision).with(viewer)).andExpect(status().isNoContent());
        mvc.perform(decide(face, decision).with(viewer)).andExpect(status().isConflict());
        mvc.perform(decide(next, decision).with(viewer)).andExpect(status().isConflict());
        assertThat(matchedRevision(face)).isZero();
        assertThat(count("face_candidates")).isOne();
        mvc.perform(get(queue).with(viewer))
                .andExpect(jsonPath("$.revision").value(1))
                .andExpect(jsonPath("$.total").value(1))
                .andExpect(jsonPath("$.items[0].id").value(next))
                .andExpect(jsonPath("$.items[0].candidates[0].count").value(2));
        var manual =
                Map.of("action", "CONFIRM", "revision", 1, "personId", second, "groupRevision", 1);
        mvc.perform(decide(next, manual).with(viewer)).andExpect(status().isNoContent());
        mvc.perform(get(path + "/face-tags?assetId=" + other).with(viewer))
                .andExpect(jsonPath("$[0].person.id").value(second));
        assertThat(count("face_candidates")).isZero();
    }

    @Test
    void manualCorrectionAndTrashRetireOnlyCandidatesLosingExamples() throws Exception {
        var moved = group("person", "Тарас", false);
        var trashed = group("person", "Олена", false);
        var unchanged = group("person", "Петро", false);
        long removed = memory;
        scan(asset, face, "person", moved);
        scan(other, UUID.randomUUID().toString(), "person", trashed);
        memory = created(path + "/memories", "{\"title\":\"Winter\",\"albumId\":0}");
        var observation = UUID.randomUUID().toString();
        var source = UUID.randomUUID().toString();
        image(source);
        pending(source, observation, "person");
        int position = 1;
        for (String person : List.of(moved, trashed, unchanged)) {
            var key = UUID.randomUUID().toString();
            image(key);
            scan(key, UUID.randomUUID().toString(), "person", person);
            candidate(observation, person, position++);
        }
        mvc.perform(decide(face, Map.of("action", "DISMISS", "revision", 0)))
                .andExpect(status().isNoContent());
        assertThat(count("face_candidates")).isEqualTo(2);
        mvc.perform(delete(path + "/memories/" + removed)).andExpect(status().isNoContent());
        assertThat(count("face_people")).isEqualTo(3);
        mvc.perform(get(path + "/face-reviews?pending=true"))
                .andExpect(jsonPath("$.items[0].candidates.length()").value(1))
                .andExpect(jsonPath("$.items[0].candidates[0].id").value(unchanged));
    }

    @Test
    void queueSuppressesObsoleteSuggestionsAndRejectsDuplicateAssignmentsInOnePhoto()
            throws Exception {
        pending(asset, face, "dog");
        db.update(
                "update face_observations set person_id=?,review_pending=false where id=?",
                group("dog", "Собака 1", true),
                face);
        var target = group("dog", "Рекс", false);
        scan(other, UUID.randomUUID().toString(), "dog", target);
        candidate(face, target, 1);
        var queue = path + "/face-reviews?pending=true";
        mvc.perform(get(queue)).andExpect(jsonPath("$.items[0].candidates[0].id").value(target));
        db.update("update face_candidates set observation_revision=0 where face_id=?", face);
        mvc.perform(get(queue)).andExpect(jsonPath("$.items[0].candidates").isEmpty());
        db.update("update face_candidates set observation_revision=1 where face_id=?", face);
        db.update("insert into face_rejections(face_id,person_id) values(?,?)", face, target);
        mvc.perform(get(queue)).andExpect(jsonPath("$.items[0].candidates").isEmpty());
        db.update("delete from face_rejections where face_id=?", face);
        db.update("update memory_assets set face_revision=1 where id=?", other);
        mvc.perform(get(queue)).andExpect(jsonPath("$.items[0].candidates").isEmpty());
        db.update(
                """
                insert into face_observations(collection_id,id,asset_id,x,y,w,h,model,category,person_id)
                values(?,?,?,0,0,0.1,0.1,'model','dog',?)
                """,
                id,
                UUID.randomUUID().toString(),
                asset,
                target);
        mvc.perform(get(queue)).andExpect(jsonPath("$.items[0].candidates").isEmpty());
        mvc.perform(
                        decide(
                                face,
                                Map.of(
                                        "action",
                                        "CONFIRM",
                                        "revision",
                                        1,
                                        "personId",
                                        target,
                                        "groupRevision",
                                        0)))
                .andExpect(status().isBadRequest());
        mvc.perform(get(queue)).andExpect(jsonPath("$.total").value(1));
        db.update("update memory_assets set face_revision=1 where id=?", asset);
        mvc.perform(get(queue)).andExpect(jsonPath("$.total").value(0));
        mvc.perform(get(path + "/people")).andExpect(jsonPath("$.reviewCount").value(0));
    }

    @Test
    void onlyViewersCanNameOrDismissPendingAnimalsWithoutCandidates() throws Exception {
        var queue = path + "/face-reviews?pending=true";
        pending(asset, face, "cat");
        String fresh = UUID.randomUUID().toString();
        scan(other, fresh, "cat", null);
        var outsider = user("outsider@example.org").roles("OWNER");
        var create = Map.of("action", "NAME", "revision", 1, "name", "Кіт");
        mvc.perform(get(queue).with(outsider)).andExpect(status().isForbidden());
        mvc.perform(decide(face, create).with(outsider)).andExpect(status().isForbidden());
        verify(storage, never()).createViewUrl(anyString());
        assertThat(count("face_people")).isZero();
        grant("guest@example.org", "VIEW");
        var viewer = user("guest@example.org").roles("MEMBER");
        mvc.perform(get(queue).with(viewer))
                .andExpect(jsonPath("$.total").value(1))
                .andExpect(jsonPath("$.items[0].candidates").isEmpty());
        mvc.perform(decide(face, create).with(viewer)).andExpect(status().isNoContent());
        mvc.perform(get(path + "/people"))
                .andExpect(jsonPath("$.reviewCount").value(0))
                .andExpect(jsonPath("$.people[0].placeholder").value(false))
                .andExpect(jsonPath("$.people[0].name").value("Кіт"));
        assertThat(matchedRevision(face)).isZero();
        db.update("update face_observations set review_pending=true where id=?", fresh);
        mvc.perform(decide(fresh, Map.of("action", "DISMISS", "revision", 0)).with(viewer))
                .andExpect(status().isNoContent());
        mvc.perform(get(queue)).andExpect(jsonPath("$.total").value(0));
        assertThat(count("face_observations")).isOne();
    }

    @Test
    void confirmingAnUnassignedDogDoesNotLookLikeAnAutomaticFirstMatch() throws Exception {
        String dog = group("dog", "Собака 1", true);
        scan(asset, face, "dog", null);
        scan(other, UUID.randomUUID().toString(), "dog", dog);
        assertThat(matchedRevision(face)).isEqualTo(-1);
        var body = Map.of("revision", 0, "action", "CONFIRM", "groupRevision", 0, "personId", dog);
        mvc.perform(decide(face, body)).andExpect(status().isNoContent());
        assertThat(matchedRevision(face)).isZero();
        mvc.perform(get(path + "/face-tags?assetId=" + asset))
                .andExpect(jsonPath("$[0].revision").value(1))
                .andExpect(jsonPath("$[0].person.id").value(dog));
    }

    @Test
    void contributorMergesThenViewerSplitsMovesAndDismissesSingleDetections() throws Exception {
        grant("editor@example.org", "CONTRIBUTE");
        grant("viewer@example.org", "VIEW");
        var contributor = user("editor@example.org").roles("MEMBER");
        var viewer = user("viewer@example.org").roles("MEMBER");
        String first = group("person", "Олена", false);
        String second = group("person", "Людина 1", true);
        scan(asset, face, "person", first);
        String moved = UUID.randomUUID().toString();
        scan(other, moved, "person", second);
        mvc.perform(edit(second, Map.of("revision", 0, "personId", first)).with(contributor))
                .andExpect(status().isNoContent());
        assertThat(matchedRevision(moved)).isZero();
        assertThat(matchedRevision(face)).isEqualTo(-1);
        assertThat(count("face_people")).isOne();
        mvc.perform(decide(moved, Map.of("revision", 0, "action", "DISMISS")).with(viewer))
                .andExpect(status().isConflict());
        var photos = path + "/memories/previews?personId=" + first + "&albumId=0&size=1";
        var result =
                mvc.perform(get(photos))
                        .andExpect(status().isOk())
                        .andExpect(jsonPath("$.totalItems").value(2))
                        .andExpect(jsonPath("$.items[0].memory.assets.length()").value(1))
                        .andReturn()
                        .getResponse();
        String cursor = json.readTree(result.getContentAsByteArray()).get("nextCursor").asText();
        mvc.perform(get(photos).param("cursor", cursor))
                .andExpect(jsonPath("$.hasMore").value(false));

        mvc.perform(
                        decide(moved, Map.of("revision", 1, "action", "NAME", "name", "Тарас"))
                                .with(viewer))
                .andExpect(status().isNoContent());
        assertThat(count("face_people")).isEqualTo(2);
        mvc.perform(get(photos).param("cursor", cursor)).andExpect(status().isConflict());
        mvc.perform(get(photos)).andExpect(jsonPath("$.totalItems").value(1));
        mvc.perform(
                        decide(
                                        moved,
                                        Map.of(
                                                "revision",
                                                2,
                                                "action",
                                                "CONFIRM",
                                                "groupRevision",
                                                2,
                                                "personId",
                                                first))
                                .with(viewer))
                .andExpect(status().isNoContent());
        mvc.perform(get(photos)).andExpect(jsonPath("$.totalItems").value(2));
        mvc.perform(decide(moved, Map.of("revision", 3, "action", "DISMISS")).with(viewer))
                .andExpect(status().isNoContent());
        assertThat(count("face_observations")).isOne();
        assertThat(count("face_scans")).isEqualTo(2);
    }

    @Test
    void movingRejectsADestinationRenamedDuringReview() throws Exception {
        grant("viewer@example.org", "VIEW");
        var viewer = user("viewer@example.org").roles("MEMBER");
        String target = group("person", "Людина 1", true);
        String source = group("person", "Людина 2", true);
        scan(asset, face, "person", source);
        scan(other, UUID.randomUUID().toString(), "person", target);
        mvc.perform(edit(target, Map.of("revision", 0, "name", "Олена")))
                .andExpect(status().isNoContent());
        mvc.perform(
                        decide(
                                        face,
                                        Map.of(
                                                "revision",
                                                0,
                                                "action",
                                                "CONFIRM",
                                                "groupRevision",
                                                0,
                                                "personId",
                                                target))
                                .with(viewer))
                .andExpect(status().isConflict());
        mvc.perform(get(path + "/face-tags?assetId=" + asset).with(viewer))
                .andExpect(jsonPath("$[0].person.id").value(source));
    }

    @Test
    void noSelectionOrOptOutEvenForOwner() throws Exception {
        mvc.perform(get(path + "/face-scan-candidates")).andExpect(status().isNotFound());
        mvc.perform(post(path + "/face-scans")).andExpect(status().isNotFound());
        mvc.perform(delete(path + "/face-scans/assets/" + asset)).andExpect(status().isNotFound());
        mvc.perform(delete(path + "/face-recognition")).andExpect(status().isNotFound());
        assertThat(count("face_scans")).isZero();
    }

    @Test
    void familyMembersCanReviewAndEditTheGlobalCollection() throws Exception {
        id = db.queryForObject("select id from memory_collections where is_global", Long.class);
        path = "/api/collections/" + id;
        memory = created(path + "/memories", "{\"title\":\"Spring\",\"albumId\":0}");
        String key = UUID.randomUUID().toString();
        image(key);
        String person = group("person", "Людина 1", true);
        scan(key, face, "person", person);
        var member = user("member@example.org").roles("MEMBER");
        mvc.perform(get(path + "/face-reviews?personId=" + person).with(member))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.total").value(1));
        Long revision =
                db.queryForObject(
                        "select face_revision from memory_collections where id=?", Long.class, id);
        mvc.perform(edit(person, Map.of("revision", revision, "name", "Олена")).with(member))
                .andExpect(status().isNoContent());
        mvc.perform(delete(path + "/memories/" + memory)).andExpect(status().isNoContent());
    }

    @Test
    void deniedReadsAndWritesStayPrivateAfterGrantRevocation() throws Exception {
        String group = group("person", "Олена", false);
        scan(asset, face, "person", group);
        var viewer = user("former@example.org").roles("OWNER");
        grant("former@example.org", "VIEW");
        mvc.perform(get(path + "/people").with(viewer)).andExpect(status().isOk());
        db.update("delete from collection_access_grants where collection_id=?", id);
        for (String endpoint :
                new String[] {
                    "/people",
                    "/face-tags?assetId=" + asset,
                    "/face-reviews",
                    "/memories/previews?personId=" + group
                }) {
            mvc.perform(get(path + endpoint).with(viewer)).andExpect(status().isForbidden());
        }
        mvc.perform(edit(group, Map.of("revision", 0, "name", "Other")).with(viewer))
                .andExpect(status().isForbidden());
        mvc.perform(decide(face, Map.of("revision", 0, "action", "DISMISS")).with(viewer))
                .andExpect(status().isForbidden());
        mvc.perform(get(path + "/face-tags?assetId=" + asset))
                .andExpect(jsonPath("$[0].person.name").value("Олена"));
    }

    @Test
    void rejectsInvalidNamesForeignAndIncompatibleDestinationsAtomically() throws Exception {
        String person = group("person", "Олена", false);
        String cat = group("cat", "Кіт 1", true);
        scan(asset, face, "person", person);
        scan(other, UUID.randomUUID().toString(), "cat", cat);
        long another = created("/api/collections", "{\"name\":\"Private\"}");
        String foreign = UUID.randomUUID().toString();
        db.update(
                "insert into face_people(collection_id,id,name) values(?,?,'Other')",
                another,
                foreign);
        mvc.perform(get(path + "/face-reviews?personId=" + foreign))
                .andExpect(status().isNotFound());
        mvc.perform(edit(person, Map.of("revision", 0, "personId", foreign)))
                .andExpect(status().isNotFound());
        mvc.perform(edit(foreign, Map.of("revision", 0, "name", "Other")))
                .andExpect(status().isNotFound());
        mvc.perform(
                        decide(
                                face,
                                Map.of(
                                        "revision",
                                        0,
                                        "action",
                                        "CONFIRM",
                                        "groupRevision",
                                        0,
                                        "personId",
                                        foreign)))
                .andExpect(status().isNotFound());
        mvc.perform(edit(person, Map.of("revision", 0, "name", "  ")))
                .andExpect(status().isBadRequest());
        mvc.perform(edit(person, Map.of("revision", 0, "name", "test", "personId", cat)))
                .andExpect(status().isBadRequest());
        mvc.perform(edit(person, Map.of("revision", 0, "personId", cat)))
                .andExpect(status().isBadRequest());
        mvc.perform(
                        decide(
                                face,
                                Map.of(
                                        "revision",
                                        0,
                                        "action",
                                        "CONFIRM",
                                        "groupRevision",
                                        0,
                                        "personId",
                                        cat)))
                .andExpect(status().isBadRequest());
        mvc.perform(get(path + "/people")).andExpect(jsonPath("$.revision").value(0));
        mvc.perform(get(path + "/face-tags?assetId=" + asset))
                .andExpect(jsonPath("$[0].person.id").value(person));
    }

    private MockHttpServletRequestBuilder trash(List<Long> ids) throws Exception {
        return post(path + "/memories/trash")
                .contentType(MediaType.APPLICATION_JSON)
                .content(json.writeValueAsBytes(Map.of("memoryIds", ids)));
    }

    @Test
    void contributorPagesAndSelectsOnlyRecoverableMemoriesInStableOrder() throws Exception {
        String endpoint = path + "/memories/deleted";
        long second = created(path + "/memories", "{\"title\":\"Winter\",\"albumId\":0}");
        long expired = created(path + "/memories", "{\"title\":\"Old\",\"albumId\":0}");
        created(path + "/memories", "{\"title\":\"Active\",\"albumId\":0}");
        mvc.perform(trash(List.of(memory, second, expired))).andExpect(status().isNoContent());
        db.update("update memories set purge_at='2020-01-01' where id=?", expired);
        grant("viewer@example.org", "VIEW");
        var viewer = user("viewer@example.org").roles("MEMBER");
        mvc.perform(get(endpoint + "?page=0").with(viewer)).andExpect(status().isForbidden());
        mvc.perform(get(endpoint + "/selection").with(viewer)).andExpect(status().isForbidden());
        mvc.perform(get(endpoint + "?page=0&size=1"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items.length()").value(1))
                .andExpect(jsonPath("$.items[0].id").value(second))
                .andExpect(jsonPath("$.totalItems").value(2))
                .andExpect(jsonPath("$.page").value(0))
                .andExpect(jsonPath("$.size").value(1))
                .andExpect(jsonPath("$.hasMore").value(true));
        verify(storage, never()).createViewUrl(anyString());
        mvc.perform(get(endpoint + "?page=1&size=1"))
                .andExpect(jsonPath("$.items[0].id").value(memory))
                .andExpect(jsonPath("$.items[0].assets.length()").value(2))
                .andExpect(jsonPath("$.items[0].assets[0].previewUrl").value("signed-preview"))
                .andExpect(jsonPath("$.items[0].albumIds[0]").value(0))
                .andExpect(jsonPath("$.hasMore").value(false));
        mvc.perform(get(endpoint + "?page=2&size=1"))
                .andExpect(jsonPath("$.items").isEmpty())
                .andExpect(jsonPath("$.totalItems").value(2));
        mvc.perform(get(endpoint + "/selection"))
                .andExpect(jsonPath("$.length()").value(2))
                .andExpect(jsonPath("$[0].id").value(second))
                .andExpect(jsonPath("$[1].id").value(memory))
                .andExpect(jsonPath("$[1].deletedAt").isNotEmpty());
        mvc.perform(post(endpoint + "/" + expired + "/restore")).andExpect(status().isGone());
        mvc.perform(get(endpoint + "?page=-1")).andExpect(status().isBadRequest());
        mvc.perform(get(endpoint + "?size=61")).andExpect(status().isBadRequest());
    }

    @Test
    void oldSelectionCannotRestoreOrPermanentlyDeleteATrashedAgainMemory() throws Exception {
        String endpoint = path + "/memories/deleted";
        String item = endpoint + "/" + memory;
        mvc.perform(trash(List.of(memory))).andExpect(status().isNoContent());
        var response =
                mvc.perform(get(endpoint + "/selection"))
                        .andExpect(status().isOk())
                        .andReturn()
                        .getResponse();
        String first =
                json.readTree(response.getContentAsByteArray()).get(0).get("deletedAt").asText();
        mvc.perform(post(item + "/restore").param("expectedDeletedAt", first))
                .andExpect(status().isOk());
        mvc.perform(trash(List.of(memory))).andExpect(status().isNoContent());
        mvc.perform(post(item + "/restore").param("expectedDeletedAt", first))
                .andExpect(status().isConflict());
        mvc.perform(delete(item).param("expectedDeletedAt", first))
                .andExpect(status().isConflict());
        verify(storage, never()).delete(anyString());
        var current = memories.findByIdAndDeletedAtIsNotNull(memory).orElseThrow();
        mvc.perform(delete(item).param("expectedDeletedAt", current.getDeletedAt().toString()))
                .andExpect(status().isNoContent());
        assertThat(memories.findById(memory)).isEmpty();
    }

    @Test
    void datesUseViewerCalendarForInstantsButKeepCameraClockAndFallBackToAddedDate()
            throws Exception {
        var person = group("person", "Anna", false);
        scan(asset, face, "person", person);
        String endpoint = path + "/memories";
        var added = created(endpoint, "{\"title\":\"Text\",\"albumId\":0}");
        var after = created(endpoint, "{\"title\":\"After\",\"albumId\":0}");
        db.update(
                "update memories set captured_at=? where id=?",
                Timestamp.from(Instant.parse("2024-03-11T03:59:59Z")),
                memory);
        db.update(
                "update memories set created_at=? where id=?",
                Timestamp.from(Instant.parse("2024-03-10T05:00:00Z")),
                added);
        db.update(
                "update memories set created_at=? where id=?",
                Timestamp.from(Instant.parse("2024-03-11T04:00:00Z")),
                after);
        String filter = "?from=2024-03-10&to=2024-03-10&zone=America/New_York";
        mvc.perform(get(endpoint + "/latest" + filter))
                .andExpect(jsonPath("$.length()").value(2))
                .andExpect(jsonPath("$[0].id").value(memory));
        mvc.perform(get(endpoint + "/selection" + filter + "&albumId=0"))
                .andExpect(jsonPath("$.length()").value(2))
                .andExpect(jsonPath("$[1]").value(added));
        mvc.perform(get(endpoint + "/previews" + filter + "&size=1"))
                .andExpect(jsonPath("$.totalItems").value(3))
                .andExpect(jsonPath("$.hasMore").value(true));
        mvc.perform(get(endpoint + "/previews" + filter + "&personId=" + person))
                .andExpect(jsonPath("$.items[0].memory.capturedAt").value("2024-03-11T03:59:59Z"))
                .andExpect(jsonPath("$.totalItems").value(1));
        db.update(
                "update memories set file_modified_at=captured_at, captured_at=null where id=?",
                memory);
        mvc.perform(get(endpoint + "/previews" + filter + "&personId=" + person))
                .andExpect(
                        jsonPath("$.items[0].memory.fileModifiedAt").value("2024-03-11T03:59:59Z"))
                .andExpect(jsonPath("$.totalItems").value(1));
        db.update(
                "update memories set captured_at=file_modified_at, capture_time_unzoned=true where id=?",
                memory);
        mvc.perform(get(endpoint + "/previews" + filter + "&personId=" + person))
                .andExpect(jsonPath("$.totalItems").value(0));
        mvc.perform(get(endpoint + "/previews" + filter))
                .andExpect(jsonPath("$.totalItems").value(1));
        mvc.perform(get(endpoint + "/selection?from=2024-03-11"))
                .andExpect(jsonPath("$.length()").value(2));
        mvc.perform(get(endpoint + "/latest?to=2024-03-10"))
                .andExpect(jsonPath("$.length()").value(1));
        mvc.perform(get(endpoint + "/latest?to=2024-03-10&from=2024-03-11"))
                .andExpect(status().isBadRequest());
        mvc.perform(get(endpoint + "/selection?zone=invalid")).andExpect(status().isBadRequest());
        mvc.perform(get(endpoint + "/previews?from=2024-02-30")).andExpect(status().isBadRequest());
    }

    @Test
    void bulkTrashRemovesScansAndRetryPreservesTheOriginalDeadlineAndActor() throws Exception {
        grant("editor@example.org", "CONTRIBUTE");
        scan(asset, face, "person", group("person", "Anna", false));
        long second = created(path + "/memories", "{\"title\":\"Winter\",\"albumId\":0}");
        var ids = List.of(memory, second, memory);
        mvc.perform(trash(ids).with(user("editor@example.org").roles("MEMBER")))
                .andExpect(status().isNoContent());
        var first = memories.findByIdAndDeletedAtIsNotNull(memory).orElseThrow();
        var next = memories.findByIdAndDeletedAtIsNotNull(second).orElseThrow();
        assertThat(first.getDeletedByEmail()).isEqualTo("editor@example.org");
        assertThat(next.getDeletedAt()).isEqualTo(first.getDeletedAt());
        assertThat(Duration.between(first.getDeletedAt(), first.getPurgeAt()))
                .isEqualTo(Duration.ofDays(7));
        assertThat(count("face_scans")).isZero();
        assertThat(count("face_people")).isZero();

        mvc.perform(trash(ids)).andExpect(status().isNoContent());
        var retried = memories.findByIdAndDeletedAtIsNotNull(memory).orElseThrow();
        assertThat(retried.getDeletedByEmail()).isEqualTo(first.getDeletedByEmail());
        assertThat(retried.getPurgeAt()).isEqualTo(first.getPurgeAt());
        assertThat(
                        db.queryForList(
                                "select face_revision from memory_assets where memory_id=?",
                                Long.class,
                                memory))
                .containsExactly(1L, 1L);
        mvc.perform(post(path + "/memories/deleted/" + memory + "/restore"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.assets.length()").value(2))
                .andExpect(jsonPath("$.albumIds.length()").value(1));
    }

    @Test
    void bulkTrashRejectsViewersAndMixedCollectionsWithoutChangingAnyMemory() throws Exception {
        grant("viewer@example.org", "VIEW");
        scan(asset, face, "person", group("person", "Anna", false));
        var another = created("/api/collections", "{\"name\":\"Other\"}");
        var foreign =
                created(
                        "/api/collections/" + another + "/memories",
                        "{\"title\":\"Trip\",\"albumId\":0}");
        mvc.perform(trash(List.of(memory)).with(user("viewer@example.org").roles("MEMBER")))
                .andExpect(status().isForbidden());
        mvc.perform(trash(List.of(memory, foreign))).andExpect(status().isNotFound());
        mvc.perform(trash(List.of(memory, Long.MAX_VALUE))).andExpect(status().isNotFound());
        assertThat(memories.findByIdAndDeletedAtIsNull(memory)).isPresent();
        assertThat(memories.findByIdAndDeletedAtIsNull(foreign)).isPresent();
        assertThat(count("face_scans")).isOne();
    }

    @Test
    void bulkTrashDoesNotAcceptHiddenInitialUploads() throws Exception {
        long active = created(path + "/memories", "{\"title\":\"Winter\",\"albumId\":0}");
        db.update(
                "update memory_assets set status='PENDING_UPLOAD', object_key=? where id=?",
                asset + MemoryAsset.INITIAL_PENDING_SUFFIX,
                asset);
        mvc.perform(trash(List.of(active, memory))).andExpect(status().isNotFound());
        assertThat(memories.findByIdAndDeletedAtIsNull(active)).isPresent();
        assertThat(memories.findUploadTargetByIdAndDeletedAtIsNull(memory)).isPresent();
    }

    @Test
    void bulkTrashValidatesTheEntireRequestBeforeDeduplication() throws Exception {
        mvc.perform(trash(List.of())).andExpect(status().isBadRequest());
        mvc.perform(trash(List.of(memory, 0L))).andExpect(status().isBadRequest());
        mvc.perform(trash(java.util.Arrays.asList(memory, null)))
                .andExpect(status().isBadRequest());
        mvc.perform(trash(Collections.nCopies(101, memory))).andExpect(status().isBadRequest());
        assertThat(memories.findByIdAndDeletedAtIsNull(memory)).isPresent();
    }

    @Test
    void bulkTrashAcceptsAFullBatchWithAnAlreadyDeletedMemory() throws Exception {
        mvc.perform(delete(path + "/memories/" + memory)).andExpect(status().isNoContent());
        var previous = memories.findByIdAndDeletedAtIsNotNull(memory).orElseThrow();
        var album =
                db.queryForObject(
                        "select album_id from memory_albums where memory_id=?", Long.class, memory);
        var items = new ArrayList<Memory>();
        for (int i = 1; i < 100; i++) {
            items.add(new Memory(id, album, "Trip " + i, null, "family@example.org", "MEMBER"));
        }
        var ids = new ArrayList<Long>();
        ids.add(memory);
        memories.saveAll(items).forEach(item -> ids.add(item.getId()));
        mvc.perform(trash(ids)).andExpect(status().isNoContent());
        assertThat(memories.findAllByCollectionIdAndDeletedAtIsNotNullOrderByDeletedAtDesc(id))
                .hasSize(100);
        assertThat(memories.findByIdAndDeletedAtIsNotNull(memory).orElseThrow().getPurgeAt())
                .isEqualTo(previous.getPurgeAt());
    }

    @Test
    void trashRemovesScansIncludingLegacyExclusionsSoRestoreCanBeRediscovered() throws Exception {
        String group = group("person", "Олена", false);
        scan(asset, face, "person", group);
        db.update(
                "insert into face_scans(collection_id,asset_id,status,revision)"
                        + " values(?,?,'EXCLUDED',0)",
                id,
                other);
        mvc.perform(delete(path + "/memories/" + memory)).andExpect(status().isNoContent());
        assertThat(count("face_observations")).isZero();
        assertThat(count("face_people")).isZero();
        assertThat(count("face_scans")).isZero();
        mvc.perform(post(path + "/memories/deleted/" + memory + "/restore"))
                .andExpect(status().isOk());
        assertThat(count("face_scans")).isZero();
        assertThat(
                        db.queryForObject(
                                "select face_revision from memory_assets where id=?",
                                Long.class,
                                asset))
                .isEqualTo(2);
    }

    @Test
    void staleOrNonPhotoScansCannotBeReviewedOrEdited() throws Exception {
        String group = group("person", "Олена", false);
        scan(asset, face, "person", group);
        scan(other, UUID.randomUUID().toString(), "person", group);
        db.update("update memory_assets set content_type='video/mp4' where id=?", asset);
        db.update("update memory_assets set face_revision=1 where id=?", other);
        mvc.perform(get(path + "/face-reviews")).andExpect(jsonPath("$.total").value(0));
        mvc.perform(edit(group, Map.of("revision", 0, "name", "Other")))
                .andExpect(status().isNotFound());
        mvc.perform(decide(face, Map.of("revision", 0, "action", "DISMISS")))
                .andExpect(status().isNotFound());
        assertThat(count("face_observations")).isEqualTo(2);
    }

    @Test
    void platformOwnerIsIdentifiedBySubject() {
        db.update(
                "update memory_collections set created_by_subject='owner-subject' where id=?", id);
        assertThat(
                        queries.people(
                                        id,
                                        null,
                                        new RequestActor(
                                                "changed@example.org",
                                                UserRole.MEMBER,
                                                "owner-subject"))
                                .enabled())
                .isTrue();
        org.assertj.core.api.Assertions.assertThatThrownBy(
                        () ->
                                queries.people(
                                        id,
                                        null,
                                        new RequestActor("family@example.org", UserRole.OWNER)))
                .isInstanceOf(org.springframework.security.access.AccessDeniedException.class);
    }
}
