package com.gugum.familyservice.memory;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.when;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.gugum.familyservice.collection.RequestActor;
import com.gugum.familyservice.media.MediaStorage;
import com.gugum.familyservice.security.UserRole;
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
import org.springframework.test.web.servlet.ResultActions;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
@WithMockUser(username = "family@example.org", roles = "MEMBER")
class FaceControllerTest {
    @Autowired MockMvc mvc;
    @Autowired ObjectMapper json;
    @Autowired JdbcTemplate db;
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

    private String selection(String key, int revision) {
        return """
            {"generation":0,"enable":true,"detectPeopleAndAnimals":true,"assets":[{"assetId":"%s","revision":%d}]}
            """
                .formatted(key, revision);
    }

    private ResultActions queue(String body) throws Exception {
        return mvc.perform(
                post(path + "/face-scans").contentType(MediaType.APPLICATION_JSON).content(body));
    }

    private void detect(String key, String observation) throws Exception {
        queue(selection(key, 0)).andExpect(status().isNoContent());
        db.update("update face_scans set status='DONE' where asset_id=?", key);
        db.update(
                """
            insert into face_observations(collection_id,id,asset_id,x,y,w,h,model,embedding)
            values(?,?,?,0.2,0.2,0.3,0.3,'model',?)
            """,
                id,
                observation,
                key,
                new byte[] {1, 2, 3});
    }

    private ResultActions decision(String observation, String body) throws Exception {
        return mvc.perform(
                put(path + "/faces/" + observation + "/decision")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(body));
    }

    private String name() throws Exception {
        detect(asset, face);
        decision(face, "{\"revision\":0,\"action\":\"NAME\",\"name\":\"Олена\"}")
                .andExpect(status().isNoContent());
        return db.queryForObject(
                "select person_id from face_observations where id=?", String.class, face);
    }

    private int count(String table) {
        return db.queryForObject(
                "select count(*) from " + table + " where collection_id=?", Integer.class, id);
    }

    @Test
    void privateOwnerQueuesAndReviewsThenFiltersConfirmedPhotosOnly() throws Exception {
        mvc.perform(get(path + "/face-scan-candidates"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items.length()").value(2))
                .andExpect(jsonPath("$.generation").value(0));
        String person = name();
        String second = UUID.randomUUID().toString();
        detect(other, second);
        db.update("update face_observations set suggested_person_id=? where id=?", person, second);
        mvc.perform(get(path + "/face-reviews"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items[0].suggestion.name").value("Олена"))
                .andExpect(jsonPath("$.items[0].embedding").doesNotExist());
        mvc.perform(get(path + "/people?albumId=0"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.people[0].count").value(1))
                .andExpect(jsonPath("$.pending").value(1));
        var photos = path + "/memories/previews?personId=" + person + "&albumId=0&size=1";
        mvc.perform(get(photos))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.totalItems").value(1))
                .andExpect(jsonPath("$.items[0].assetId").value(asset))
                .andExpect(jsonPath("$.items[0].memory.assets.length()").value(1));
        decision(second, "{\"action\":\"CONFIRM\",\"personId\":\"" + person + "\",\"revision\":0}")
                .andExpect(status().isNoContent());
        var result =
                mvc.perform(get(photos))
                        .andExpect(status().isOk())
                        .andExpect(jsonPath("$.totalItems").value(2))
                        .andReturn()
                        .getResponse();
        String cursor = json.readTree(result.getContentAsByteArray()).get("nextCursor").asText();
        mvc.perform(get(photos).param("cursor", cursor))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.hasMore").value(false));
        var conflict =
                decision(second, "{\"action\":\"UNLINK\",\"revision\":0}")
                        .andExpect(status().isConflict())
                        .andReturn()
                        .getResponse();
        // A sendError response would be committed and trigger secondary dispatch
        // in the real servlet container, unlike a normal 409 response.
        assertThat(conflict.isCommitted()).isFalse();
        decision(second, "{\"action\":\"UNLINK\",\"revision\":1}")
                .andExpect(status().isNoContent());
        mvc.perform(get(photos).param("cursor", cursor)).andExpect(status().isConflict());
        mvc.perform(get(path + "/face-tags").param("assetId", asset))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].person.name").value("Олена"));
        mvc.perform(delete(path + "/people/" + person)).andExpect(status().isNoContent());
        assertThat(count("face_people")).isZero();
        assertThat(
                        db.queryForObject(
                                "select status from face_scans where asset_id=?",
                                String.class,
                                asset))
                .isEqualTo("EXCLUDED");
    }

    @Test
    void excludesInvalidatesPickerAndErasesOnTrashOrDisable() throws Exception {
        name();
        mvc.perform(delete(path + "/face-scans/assets/" + asset)).andExpect(status().isNoContent());
        queue(selection(asset, 1)).andExpect(status().isConflict());
        queue(selection(asset, 2)).andExpect(status().isConflict());
        queue(
                        selection(asset, 2)
                                .replace(
                                        "\"revision\":2",
                                        "\"revision\":2,\"includeExcluded\":true"))
                .andExpect(status().isNoContent());
        detect(other, UUID.randomUUID().toString());
        mvc.perform(delete(path + "/memories/" + memory)).andExpect(status().isNoContent());
        assertThat(count("face_observations")).isZero();
        assertThat(count("face_scans")).isZero();
        mvc.perform(post(path + "/memories/deleted/" + memory + "/restore"))
                .andExpect(status().isOk());
        queue(selection(other, 1)).andExpect(status().isConflict());
        queue(selection(other, 3)).andExpect(status().isNoContent());
        mvc.perform(delete(path + "/face-recognition")).andExpect(status().isNoContent());
        queue(selection(other, 4)).andExpect(status().isConflict());
        assertThat(count("face_scans")).isZero();
    }

    @Test
    void contributorTrashAndRestorePreserveOwnerExclusion() throws Exception {
        name();
        mvc.perform(delete(path + "/face-scans/assets/" + asset)).andExpect(status().isNoContent());
        db.update(
                """
            insert into collection_access_grants(collection_id,user_email,permission)
            values(?,'contributor@example.org','CONTRIBUTE')
            """,
                id);
        var contributor = user("contributor@example.org").roles("MEMBER");
        mvc.perform(delete(path + "/memories/" + memory).with(contributor))
                .andExpect(status().isNoContent());
        mvc.perform(post(path + "/memories/deleted/" + memory + "/restore").with(contributor))
                .andExpect(status().isOk());
        assertThat(
                        db.queryForObject(
                                """
            select revision from face_scans where asset_id=? and status='EXCLUDED'
            """,
                                Long.class,
                                asset))
                .isEqualTo(4);
        queue(selection(asset, 4)).andExpect(status().isConflict());
        queue(
                        selection(asset, 2)
                                .replace(
                                        "\"revision\":2",
                                        "\"revision\":2,\"includeExcluded\":true"))
                .andExpect(status().isConflict());
        queue(
                        selection(asset, 4)
                                .replace(
                                        "\"revision\":4",
                                        "\"revision\":4,\"includeExcluded\":true"))
                .andExpect(status().isNoContent());
    }

    @Test
    void additiveConfirmationsPreserveReviewPassButCorrectionsInvalidateIt() throws Exception {
        String person = name();
        String confirm = "{\"action\":\"CONFIRM\",\"revision\":0,\"personId\":\"" + person + "\"}";
        String first = UUID.randomUUID().toString();
        detect(other, first);
        String second = UUID.randomUUID().toString();
        String third = UUID.randomUUID().toString();
        for (String observation : new String[] {second, third}) {
            String key = UUID.randomUUID().toString();
            image(key);
            detect(key, observation);
        }
        db.update(
                """
            update face_observations set suggested_person_id=?,matched_revision=1
            where collection_id=? and person_id is null
            """,
                person,
                id);
        decision(first, confirm).andExpect(status().isNoContent());
        decision(second, confirm).andExpect(status().isNoContent());
        mvc.perform(get(path + "/face-reviews"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items[0].suggestion.id").value(person))
                .andExpect(jsonPath("$.items[0].revision").value(0));
        mvc.perform(get(path + "/people")).andExpect(jsonPath("$.revision").value(3));
        decision(first, "{\"action\":\"UNLINK\",\"revision\":1}").andExpect(status().isNoContent());
        decision(third, confirm).andExpect(status().isConflict());
        assertThat(
                        db.queryForObject(
                                "select suggested_person_id from face_observations where id=?",
                                String.class,
                                third))
                .isNull();
    }

    @Test
    void directQueueRequiresBothReadyPreviewKeys() throws Exception {
        db.update("update memory_assets set preview_status='PENDING' where id=?", asset);
        db.update("update memory_assets set preview_medium_object_key=null where id=?", other);
        queue(selection(asset, 0)).andExpect(status().isConflict());
        queue(selection(other, 0)).andExpect(status().isConflict());
        assertThat(count("face_scans")).isZero();
    }

    @Test
    void noGlobalOrCrossCollectionAccessAndNoPartialWrites() throws Exception {
        mvc.perform(get("/api/collections/1/people").with(user("owner").roles("OWNER")))
                .andExpect(status().isForbidden());
        mvc.perform(get(path + "/people").with(user("owner").roles("OWNER")))
                .andExpect(status().isForbidden());
        long foreign = created("/api/collections", "{\"name\":\"Other\"}");
        mvc.perform(
                        post("/api/collections/" + foreign + "/face-scans")
                                .contentType(MediaType.APPLICATION_JSON)
                                .content(selection(asset, 0)))
                .andExpect(status().isNotFound());
        queue(selection(asset, 0).replace("}]", "},{\"assetId\":\"missing\",\"revision\":0}]"))
                .andExpect(status().isNotFound());
        assertThat(count("face_scans")).isZero();
        assertThat(
                        db.queryForObject(
                                "select face_revision from memory_assets where id=?",
                                Long.class,
                                asset))
                .isZero();
    }

    @Test
    void viewersAndContributorsCannotReviewOrErase() throws Exception {
        name();
        detect(other, UUID.randomUUID().toString());
        for (String permission : new String[] {"VIEW", "CONTRIBUTE"}) {
            String email = permission + "@example.org";
            db.update(
                    "insert into collection_access_grants(collection_id,user_email,permission) values(?,?,?)",
                    id,
                    email,
                    permission);
            var member = user(email).roles("MEMBER");
            mvc.perform(get(path + "/people").with(member))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.people[0].name").value("Олена"))
                    .andExpect(jsonPath("$.pending").value(0));
            mvc.perform(get(path + "/face-reviews").with(member)).andExpect(status().isForbidden());
            mvc.perform(delete(path + "/face-recognition").with(member))
                    .andExpect(status().isForbidden());
            db.update("delete from collection_access_grants where collection_id=?", id);
            mvc.perform(get(path + "/people").with(member)).andExpect(status().isForbidden());
        }
        assertThat(count("face_observations")).isEqualTo(2);
    }

    @Test
    void rejectingSuggestionKeepsPairOutOfSubsequentMatching() throws Exception {
        String person = name();
        String second = UUID.randomUUID().toString();
        detect(other, second);
        db.update("update face_observations set suggested_person_id=? where id=?", person, second);
        decision(second, "{\"action\":\"REJECT\",\"personId\":\"" + person + "\",\"revision\":0}")
                .andExpect(status().isNoContent());
        assertThat(
                        db.queryForObject(
                                "select count(*) from face_rejections where face_id=? and person_id=?",
                                Integer.class,
                                second,
                                person))
                .isOne();
        decision(second, "{\"action\":\"CONFIRM\",\"revision\":0,\"personId\":\"" + person + "\"}")
                .andExpect(status().isConflict());
        mvc.perform(get(path + "/face-reviews"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items[0].suggestion").doesNotExist());
        mvc.perform(delete(path + "/face-recognition")).andExpect(status().isNoContent());
        assertThat(count("face_observations")).isZero();
        assertThat(count("face_people")).isZero();
        assertThat(
                        db.queryForObject(
                                "select count(*) from face_rejections where face_id=?",
                                Integer.class,
                                second))
                .isZero();
    }

    @Test
    void queueRejectsInactiveOrNonImageAssetsAndRequiresExplicitOptIn() throws Exception {
        queue(selection(asset, 0).replace("\"enable\":true", "\"enable\":false"))
                .andExpect(status().isConflict());
        db.update("update memory_assets set content_type='video/mp4' where id=?", asset);
        queue(selection(asset, 0)).andExpect(status().isNotFound());
        db.update("update memory_assets set status='PENDING_UPLOAD' where id=?", other);
        queue(selection(other, 0)).andExpect(status().isNotFound());
        mvc.perform(get(path + "/face-scan-candidates"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items").isEmpty());
        mvc.perform(get(path + "/people"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.enabled").value(false));
        assertThat(count("face_scans")).isZero();
    }

    @Test
    void expandedRecognitionNeedsConsentAndFreshConfirmationToReplaceCompletedWork()
            throws Exception {
        queue(selection(asset, 0).replace("\"detectPeopleAndAnimals\":true,", ""))
                .andExpect(status().isBadRequest());
        assertThat(count("face_scans")).isZero();
        name();
        queue(selection(asset, 1)).andExpect(status().isConflict());
        String rescan =
                selection(asset, 1)
                        .replace(
                                "\"revision\":1",
                                "\"revision\":1,\"rescan\":true,\"resultRevision\":0");
        queue(rescan).andExpect(status().isConflict());
        assertThat(count("face_people")).isOne();
        queue(rescan.replace("\"resultRevision\":0", "\"resultRevision\":1"))
                .andExpect(status().isNoContent());
        assertThat(count("face_observations")).isZero();
        assertThat(count("face_people")).isZero();
        assertThat(
                        db.queryForObject(
                                "select revision from face_scans where asset_id=? and status='QUEUED'",
                                Long.class,
                                asset))
                .isEqualTo(2L);
    }

    private String subject(String key, String category) {
        String observation = UUID.randomUUID().toString();
        db.update(
                """
            insert into face_observations(collection_id,id,asset_id,x,y,w,h,model,category)
            values(?,?,?,0.2,0.2,0.3,0.3,'detector',?)
            """,
                id,
                observation,
                key,
                category);
        return observation;
    }

    private void complete(String key) throws Exception {
        queue(selection(key, 0)).andExpect(status().isNoContent());
        db.update("update face_scans set status='DONE' where asset_id=?", key);
    }

    @Test
    void aggregateFiltersCountEachPhotoOnceAndExcludeDismissedOrDeletedSubjects() throws Exception {
        complete(asset);
        complete(other);
        String body = subject(asset, "person");
        subject(asset, "dog");
        subject(asset, "dog");
        subject(other, "cat");
        mvc.perform(get(path + "/people?albumId=0"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.categories[0].id").value("category:person"))
                .andExpect(jsonPath("$.categories[0].count").value(1))
                .andExpect(jsonPath("$.categories[1].id").value("category:animal"))
                .andExpect(jsonPath("$.categories[1].count").value(2))
                .andExpect(jsonPath("$.categories[2].id").value("category:both"))
                .andExpect(jsonPath("$.categories[2].count").value(1))
                .andExpect(jsonPath("$.categories[4].count").value(1));
        var url = path + "/memories/previews?albumId=0&personId=category:";
        mvc.perform(get(url + "dog"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.totalItems").value(1))
                .andExpect(jsonPath("$.items[0].assetId").value(asset));
        mvc.perform(get(url + "both"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.totalItems").value(1));
        mvc.perform(get(url + "animal"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.totalItems").value(2));
        mvc.perform(get(url + "unknown")).andExpect(status().isBadRequest());
        mvc.perform(get(url + "animal").with(user("stranger").roles("OWNER")))
                .andExpect(status().isForbidden());
        db.update(
                """
            insert into collection_access_grants(collection_id,user_email,permission)
            values(?,'viewer@example.org','VIEW')
            """,
                id);
        var viewer = user("viewer@example.org").roles("MEMBER");
        mvc.perform(get(url + "animal").with(viewer))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.totalItems").value(2));
        String dismiss = "{\"revision\":0,\"action\":\"DISMISS\"}";
        mvc.perform(
                        put(path + "/faces/" + body + "/decision")
                                .with(viewer)
                                .contentType(MediaType.APPLICATION_JSON)
                                .content(dismiss))
                .andExpect(status().isForbidden());
        decision(body, dismiss).andExpect(status().isNoContent());
        mvc.perform(get(url + "both"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.totalItems").value(0));
        mvc.perform(delete(path + "/face-scans/assets/" + asset)).andExpect(status().isNoContent());
        mvc.perform(get(url + "animal"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.totalItems").value(1));
        mvc.perform(delete(path + "/memories/" + memory)).andExpect(status().isNoContent());
        assertThat(count("face_observations")).isZero();
        mvc.perform(get(path + "/people")).andExpect(jsonPath("$.categories").isEmpty());
    }

    @Test
    void petsAndPeopleCanBeNamedButOnlyWithinCategoryAndAppearanceVectorsStayPrivate()
            throws Exception {
        complete(asset);
        complete(other);
        String first = subject(asset, "cat");
        String pet = subject(other, "cat");
        String body = subject(other, "person");
        String dog = subject(other, "dog");
        decision(first, "{\"revision\":0,\"action\":\"NAME\",\"name\":\"Мурчик\"}")
                .andExpect(status().isNoContent());
        String person =
                db.queryForObject(
                        "select person_id from face_observations where id=?", String.class, first);
        String confirm = "{\"action\":\"CONFIRM\",\"revision\":0,\"personId\":\"" + person + "\"}";
        decision(body, confirm).andExpect(status().isBadRequest());
        decision(dog, confirm).andExpect(status().isBadRequest());
        db.update(
                """
            update face_observations set appearance_embedding=?,appearance_model='appearance',
                suggested_person_id=? where id=?
            """,
                new byte[] {4, 5, 6},
                person,
                pet);
        mvc.perform(get(path + "/face-reviews"))
                .andExpect(status().isOk())
                .andExpect(
                        jsonPath("$.items[?(@.id=='" + pet + "')].suggestion.category")
                                .value(org.hamcrest.Matchers.contains("cat")))
                .andExpect(jsonPath("$.items[*].appearanceEmbedding").doesNotExist())
                .andExpect(jsonPath("$.items[*].embedding").doesNotExist());
        mvc.perform(get(path + "/face-tags").param("assetId", other))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].hasFace").value(false))
                .andExpect(
                        jsonPath("$[?(@.id=='" + pet + "')].level")
                                .value(org.hamcrest.Matchers.contains("STRONG")))
                .andExpect(
                        jsonPath("$[?(@.id=='" + body + "')].level")
                                .value(org.hamcrest.Matchers.contains("UNKNOWN")));
        decision(pet, confirm).andExpect(status().isNoContent());
        mvc.perform(get(path + "/people"))
                .andExpect(jsonPath("$.people[0].category").value("cat"))
                .andExpect(jsonPath("$.people[0].count").value(2));
        mvc.perform(delete(path + "/people/" + person)).andExpect(status().isNoContent());
        assertThat(count("face_people")).isZero();
        assertThat(count("face_observations")).isZero();
    }

    @Test
    void legacyMixedVersionQueueNeedsExpandedConsentAndCanBeReselected() throws Exception {
        db.update("update memory_collections set face_enabled=true where id=?", id);
        db.update(
                """
            insert into face_scans(collection_id,asset_id,revision,status) values(?,?,0,'QUEUED')
            """,
                id,
                asset);
        mvc.perform(get(path + "/people"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.queued").value(0))
                .andExpect(jsonPath("$.failed").value(1));
        mvc.perform(get(path + "/face-scan-candidates"))
                .andExpect(
                        jsonPath("$.items[?(@.assetId=='" + asset + "')].status")
                                .value(org.hamcrest.Matchers.contains("FAILED")));
        queue(selection(asset, 0).replace("\"detectPeopleAndAnimals\":true,", ""))
                .andExpect(status().isBadRequest());
        assertThat(
                        db.queryForObject(
                                "select expanded_consent from face_scans where asset_id=?",
                                Boolean.class,
                                asset))
                .isFalse();
        queue(selection(asset, 0)).andExpect(status().isNoContent());
        assertThat(
                        db.queryForObject(
                                "select expanded_consent from face_scans where asset_id=? and revision=1",
                                Boolean.class,
                                asset))
                .isTrue();
        mvc.perform(delete(path + "/face-scans/assets/" + asset)).andExpect(status().isNoContent());
        assertThat(
                        db.queryForObject(
                                "select expanded_consent from face_scans where asset_id=?",
                                Boolean.class,
                                asset))
                .isFalse();
    }

    @Test
    void legacyConfirmedNamesRemainVisibleWhileAnonymousDetectionsStayPrivate() throws Exception {
        String person = name();
        detect(other, UUID.randomUUID().toString());
        db.update("update face_scans set expanded_consent=false where collection_id=?", id);
        db.update(
                """
            insert into collection_access_grants(collection_id,user_email,permission)
            values(?,'viewer@example.org','VIEW')
            """,
                id);
        var viewer = user("viewer@example.org").roles("MEMBER");
        mvc.perform(get(path + "/people").with(viewer))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.categories").isEmpty())
                .andExpect(jsonPath("$.people[0].name").value("Олена"));
        var url = path + "/memories/previews?personId=";
        mvc.perform(get(url + "category:person").with(viewer))
                .andExpect(jsonPath("$.totalItems").value(0));
        mvc.perform(get(url + person).with(viewer)).andExpect(jsonPath("$.totalItems").value(1));
        mvc.perform(get(path + "/face-tags").param("assetId", asset).with(viewer))
                .andExpect(jsonPath("$[0].person.name").value("Олена"))
                .andExpect(jsonPath("$[0].previewUrl").doesNotExist());
        mvc.perform(get(path + "/face-tags").param("assetId", other).with(viewer))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$").isEmpty());
    }

    @Test
    void sharedAutomaticLabelsContainOnlyOneRowPerClassAndNoObservationDetails() throws Exception {
        complete(asset);
        subject(asset, "dog");
        subject(asset, "dog");
        db.update(
                """
            insert into collection_access_grants(collection_id,user_email,permission)
            values(?,'contributor@example.org','CONTRIBUTE')
            """,
                id);
        var viewer = user("contributor@example.org").roles("MEMBER");
        mvc.perform(get(path + "/people").with(viewer))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.categories[0].portrait").doesNotExist())
                .andExpect(jsonPath("$.categories[0].count").value(1));
        mvc.perform(get(path + "/face-tags").param("assetId", asset).with(viewer))
                .andExpect(status().isOk())
                .andExpect(
                        content()
                                .json(
                                        """
                [{"id":"category:dog","category":"dog","person":null}]
                """,
                                        org.springframework.test.json.JsonCompareMode.STRICT));
        mvc.perform(get(path + "/face-tags").param("assetId", asset))
                .andExpect(jsonPath("$.length()").value(2))
                .andExpect(jsonPath("$[0].previewUrl").value("signed-preview"));
    }

    private record Pending(String faceId, String first, String second) {}

    private void candidate(String observation, String person, int rank, long revision) {
        db.update(
                """
            insert into face_candidates(collection_id,face_id,person_id,category,
                position_index,level,observation_revision) values(?,?,?,'person',?,'UNCERTAIN',?)
            """,
                id,
                observation,
                person,
                rank,
                revision);
    }

    private Pending possible() throws Exception {
        String first = name();
        String secondFace = subject(asset, "person");
        decision(secondFace, "{\"revision\":0,\"action\":\"NAME\",\"name\":\"Тарас\"}")
                .andExpect(status().isNoContent());
        String second =
                db.queryForObject(
                        "select person_id from face_observations where id=?",
                        String.class,
                        secondFace);
        String pending = UUID.randomUUID().toString();
        detect(other, pending);
        candidate(pending, first, 1, 0);
        candidate(pending, second, 2, 0);
        return new Pending(pending, first, second);
    }

    private String review(String action, String person, int revision) throws Exception {
        return json.writeValueAsString(
                java.util.Map.of("action", action, "personId", person, "revision", revision));
    }

    @Test
    void possibleMatchesIncludeLowerRanksAndKeepOtherCandidatesAfterRejection() throws Exception {
        var choice = possible();
        String gallery = path + "/face-reviews?personId=" + choice.second();
        mvc.perform(get(gallery + "&albumId=0"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.total").value(1))
                .andExpect(jsonPath("$.items[0].level").value("UNCERTAIN"))
                .andExpect(jsonPath("$.items[0].suggestion").doesNotExist())
                .andExpect(jsonPath("$.items[0].candidates[0].person.id").value(choice.first()))
                .andExpect(jsonPath("$.items[0].candidates[1].rank").value(2))
                .andExpect(jsonPath("$.items[0].candidates[1].person.id").value(choice.second()));
        mvc.perform(get(gallery + "&page=1"))
                .andExpect(jsonPath("$.items").isEmpty())
                .andExpect(jsonPath("$.total").value(1));
        mvc.perform(get(gallery + "&albumId=999999")).andExpect(jsonPath("$.total").value(0));
        mvc.perform(get(path + "/memories/previews?personId=" + choice.second()))
                .andExpect(jsonPath("$.totalItems").value(1))
                .andExpect(jsonPath("$.items[0].assetId").value(asset));

        decision(choice.faceId(), review("REJECT", "missing", 0)).andExpect(status().isConflict());
        decision(choice.faceId(), review("REJECT", choice.first(), 0))
                .andExpect(status().isNoContent());
        decision(choice.faceId(), review("CONFIRM", choice.second(), 0))
                .andExpect(status().isConflict());
        mvc.perform(get(path + "/face-reviews?personId=" + choice.first()))
                .andExpect(jsonPath("$.total").value(0));
        mvc.perform(get(gallery))
                .andExpect(jsonPath("$.items[0].level").value("UNCERTAIN"))
                .andExpect(jsonPath("$.items[0].revision").value(1))
                .andExpect(jsonPath("$.items[0].candidates.length()").value(1))
                .andExpect(jsonPath("$.items[0].candidates[0].person.id").value(choice.second()));

        // A delayed matcher must not revive the rejected pairing.
        candidate(choice.faceId(), choice.first(), 1, 1);
        mvc.perform(get(path + "/face-reviews?personId=" + choice.first()))
                .andExpect(jsonPath("$.total").value(0));
        decision(choice.faceId(), review("CONFIRM", choice.second(), 1))
                .andExpect(status().isNoContent());
        assertThat(count("face_candidates")).isZero();
        mvc.perform(get(gallery)).andExpect(jsonPath("$.total").value(0));
        mvc.perform(get(path + "/memories/previews?personId=" + choice.second()))
                .andExpect(jsonPath("$.totalItems").value(2));
    }

    @Test
    void matchingEvidenceIsOwnerOnlyAndCannotCrossCollectionsOrCategories() throws Exception {
        var choice = possible();
        db.update(
                """
            insert into collection_access_grants(collection_id,user_email,permission)
            values(?,'viewer@example.org','CONTRIBUTE')
            """,
                id);
        var viewer = user("viewer@example.org").roles("MEMBER");
        for (String person : new String[] {choice.first(), "missing"}) {
            mvc.perform(get(path + "/face-reviews").param("personId", person).with(viewer))
                    .andExpect(status().isForbidden());
        }
        mvc.perform(get(path + "/face-tags").param("assetId", other).with(viewer))
                .andExpect(jsonPath("$[0].candidates").doesNotExist())
                .andExpect(jsonPath("$[0].level").doesNotExist());
        mvc.perform(
                        put(path + "/faces/" + choice.faceId() + "/decision")
                                .with(viewer)
                                .contentType(MediaType.APPLICATION_JSON)
                                .content(review("REJECT", choice.second(), 0)))
                .andExpect(status().isForbidden());
        String foreign = UUID.randomUUID().toString();
        long another = created("/api/collections", "{\"name\":\"Private\"}");
        db.update(
                "insert into face_people(collection_id,id,name) values(?,?,'Other')",
                another,
                foreign);
        mvc.perform(get(path + "/face-reviews").param("personId", foreign))
                .andExpect(status().isNotFound());
        decision(choice.faceId(), review("CONFIRM", foreign, 0)).andExpect(status().isNotFound());
        String cat = UUID.randomUUID().toString();
        db.update(
                "insert into face_people(collection_id,id,name,category) values(?,?,'Cat','cat')",
                id,
                cat);
        for (String invalid : new String[] {foreign, cat}) {
            org.assertj.core.api.Assertions.assertThatThrownBy(
                            () -> candidate(choice.faceId(), invalid, 3, 0))
                    .isInstanceOf(org.springframework.dao.DataIntegrityViolationException.class);
        }
        assertThat(count("face_candidates")).isEqualTo(2);
    }

    @Test
    void forgettingLowerRankAlsoExcludesItsUnconfirmedPhoto() throws Exception {
        var choice = possible();
        mvc.perform(delete(path + "/people/" + choice.second())).andExpect(status().isNoContent());
        assertThat(count("face_candidates")).isZero();
        assertThat(
                        db.queryForObject(
                                "select status from face_scans where asset_id=?",
                                String.class,
                                other))
                .isEqualTo("EXCLUDED");
    }

    @Test
    void removalOfAReferenceInvalidatesAllPendingRanks() throws Exception {
        var choice = possible();
        mvc.perform(delete(path + "/face-scans/assets/" + asset)).andExpect(status().isNoContent());
        assertThat(count("face_candidates")).isZero();
        mvc.perform(get(path + "/face-reviews"))
                .andExpect(jsonPath("$.items[0].level").value("UNKNOWN"))
                .andExpect(jsonPath("$.items[0].revision").value(1));
        decision(choice.faceId(), review("REJECT", choice.first(), 0))
                .andExpect(status().isConflict());
    }

    @Test
    void oldRevisionsUnconsentedScansAndExpiredObservationsNeverSupplyRankedMatches()
            throws Exception {
        var choice = possible();
        String gallery = path + "/face-reviews?personId=" + choice.second();
        db.update("update face_scans set expanded_consent=false where asset_id=?", other);
        mvc.perform(get(gallery)).andExpect(jsonPath("$.total").value(0));
        db.update("update face_scans set expanded_consent=true where asset_id=?", other);
        db.update("update face_observations set revision=revision+1 where id=?", choice.faceId());
        mvc.perform(get(gallery)).andExpect(jsonPath("$.total").value(0));
        db.update(
                "update face_candidates set observation_revision=1 where face_id=?",
                choice.faceId());
        db.update("update face_observations set embedding=null where id=?", choice.faceId());
        mvc.perform(get(gallery)).andExpect(jsonPath("$.total").value(0));
        mvc.perform(delete(path + "/face-recognition")).andExpect(status().isNoContent());
        assertThat(count("face_candidates")).isZero();
    }

    @Test
    void platformOwnerIsIdentifiedBySubject() {
        db.update(
                "update memory_collections set created_by_subject='owner-subject' where id=?", id);
        assertThat(
                        queries.candidates(
                                        id,
                                        0,
                                        new RequestActor(
                                                "changed@example.org",
                                                UserRole.MEMBER,
                                                "owner-subject"))
                                .items())
                .hasSize(2);
        org.assertj.core.api.Assertions.assertThatThrownBy(
                        () ->
                                queries.candidates(
                                        id,
                                        0,
                                        new RequestActor("family@example.org", UserRole.OWNER)))
                .isInstanceOf(org.springframework.security.access.AccessDeniedException.class);
    }
}
