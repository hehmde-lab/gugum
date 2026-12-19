package com.gugum.familyservice.memory;

import com.gugum.familyservice.album.AlbumService;
import com.gugum.familyservice.collection.RequestActor;
import com.gugum.familyservice.media.MediaStorage;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.function.Function;
import java.util.stream.Collectors;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

@Service
@Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
class FaceQueries {
    private static final int PAGE_SIZE = 36;
    private static final Map<String, String> CATEGORY_LABELS =
            Map.of("person", "Люди", "animal", "Тварини", "both", "Люди й тварини");

    private static final String ACTIVE_ASSETS =
            """
 join face_scans s on s.collection_id=f.collection_id and s.asset_id=f.asset_id
 join memory_assets a on a.id=f.asset_id
 join memories m on a.memory_id=m.id and m.collection_id=f.collection_id
 where f.collection_id=? and m.deleted_at is null and a.status='READY'
    and s.status='DONE' and a.face_revision=s.revision and lower(a.content_type) like 'image/%'
""";
    static final String ACTIVE = " from face_observations f " + ACTIVE_ASSETS;
    static final String IN_ALBUM =
            """
             and (cast(? as bigint) is null or exists
                (select 1 from memory_albums ma where ma.memory_id=m.id and ma.album_id=?))
            """;

    private final FaceAccess access;
    private final JdbcTemplate db;
    private final MediaStorage storage;
    private final AlbumService albums;
    private final FacePreviewFeed feed;
    private final AnimalSuggestions suggestions;

    FaceQueries(
            FaceAccess access,
            JdbcTemplate db,
            MediaStorage storage,
            AlbumService albums,
            FacePreviewFeed feed,
            AnimalSuggestions suggestions) {
        this.access = access;
        this.db = db;
        this.storage = storage;
        this.albums = albums;
        this.feed = feed;
        this.suggestions = suggestions;
    }

    private Long internalAlbum(long id, Long album) {
        if (album != null && album == AlbumService.NO_ALBUM_ID) return albums.noAlbumId(id);
        return album;
    }

    People people(long id, Long album, RequestActor actor) {
        var state = access.read(id, actor);
        var resolvedAlbum = internalAlbum(id, album);
        var people = portraits(id, resolvedAlbum, List.of());
        var categories = categories(id, resolvedAlbum);
        var matches = suggestions.visible(id, people);
        long pending = people.stream().filter(Person::placeholder).count();
        return db.queryForObject(
                """
                select count(case when status='QUEUED' then 1 end),
                       count(case when status='FAILED' then 1 end),
                       count(case when status='DONE' then 1 end)
                from face_scans where collection_id=?
                """,
                (r, n) ->
                        new People(
                                true,
                                state.generation(),
                                state.revision(),
                                people,
                                categories,
                                matches,
                                pending,
                                r.getLong(1),
                                r.getLong(2),
                                r.getLong(3)),
                id);
    }

    private List<Person> portraits(long id, Long album, List<String> groups) {
        var parameters = new ArrayList<Object>();
        parameters.add(id);
        parameters.add(album);
        parameters.add(album);
        parameters.addAll(groups);
        String filter =
                groups.isEmpty()
                        ? " and f.person_id is not null"
                        : " and f.person_id in ("
                                + String.join(",", Collections.nCopies(groups.size(), "?"))
                                + ")";
        return db.query(
                """
select p.id,p.name,p.category,p.placeholder,t.* from face_people p join (
    select u.*,count(*) over(partition by u.person_id) as photo_count,
    row_number() over(partition by u.person_id order by u.created_at desc,u.asset_id) as portrait
    from (
      select f.person_id,f.asset_id,a.memory_id,a.preview_small_object_key,f.x,f.y,f.w,f.h,f.created_at,
      row_number() over(partition by f.person_id,f.asset_id order by f.id) as occurrence
"""
                        + ACTIVE
                        + IN_ALBUM
                        + filter
                        + """

    ) u where u.occurrence=1
) t on t.person_id=p.id where t.portrait=1 order by p.placeholder desc,p.name,p.id
""",
                (r, n) ->
                        new Person(
                                r.getString("id"),
                                r.getString("name"),
                                r.getLong("photo_count"),
                                photo(r),
                                r.getString("category"),
                                r.getBoolean("placeholder")),
                parameters.toArray());
    }

    private List<Category> categories(long id, Long album) {
        return db.query(
                """
                select d.category, count(distinct f.asset_id) as photo_count
                from face_observations f join detection_categories d on d.id=f.id
                """
                        + ACTIVE_ASSETS
                        + IN_ALBUM
                        + """
and d.category in ('person','animal','both')
group by d.category
order by case d.category when 'person' then 0 when 'animal' then 1 when 'both' then 2 else 3 end,d.category
""",
                (r, n) -> {
                    String category = r.getString("category");
                    return new Category(
                            "category:" + category,
                            CATEGORY_LABELS.get(category),
                            r.getLong("photo_count"),
                            category);
                },
                id,
                album,
                album);
    }

    private Photo photo(ResultSet r) throws SQLException {
        return new Photo(
                r.getString("asset_id"),
                r.getLong("memory_id"),
                url(r, "preview_small_object_key"),
                r.getFloat("x"),
                r.getFloat("y"),
                r.getFloat("w"),
                r.getFloat("h"));
    }

    private String url(ResultSet r, String field) throws SQLException {
        String key = r.getString(field);
        return key == null ? null : storage.createViewUrl(key);
    }

    private long offset(int page) {
        if (page < 0) throw new InvalidFaceRequest();
        return (long) page * PAGE_SIZE;
    }

    private static final String FOR_REVIEW =
            ACTIVE + IN_ALBUM + " and (cast(? as varchar) is null or f.person_id=?)";

    ReviewPage reviews(long id, int page, String personId, Long albumId, RequestActor actor) {
        var state = access.read(id, actor);
        if (personId != null
                && (personId.isBlank()
                        || personId.length() > 36
                        || db.queryForObject(
                                        "select count(*) from face_people where collection_id=? and"
                                                + " id=?",
                                        Long.class,
                                        id,
                                        personId)
                                != 1)) throw new FaceNotFound();
        Long album = internalAlbum(id, albumId);
        long start = offset(page);
        long total =
                db.queryForObject(
                        "select count(*) " + FOR_REVIEW,
                        Long.class,
                        id,
                        album,
                        album,
                        personId,
                        personId);
        var rows =
                start >= total
                        ? List.<Face>of()
                        : faces(
                                id,
                                FOR_REVIEW + " order by f.created_at,f.id limit ? offset ?",
                                id,
                                album,
                                album,
                                personId,
                                personId,
                                PAGE_SIZE,
                                start);
        return new ReviewPage(state.generation(), rows, start + rows.size() < total, total);
    }

    List<Face> tags(long id, String asset, RequestActor actor) {
        access.read(id, actor);
        return faces(id, ACTIVE + " and f.asset_id=? order by f.id", id, asset);
    }

    private record Observation(
            String id,
            long revision,
            Photo photo,
            String person,
            String category,
            boolean hasFace) {}

    private List<Face> faces(long id, String filter, Object... parameters) {
        List<Observation> rows =
                db.query(
                        """
                        select f.id,f.revision,f.asset_id,a.memory_id,a.preview_medium_object_key,
                               f.x,f.y,f.w,f.h,f.person_id,f.category,f.embedding is not null
                        """
                                + filter,
                        (r, n) ->
                                new Observation(
                                        r.getString(1),
                                        r.getLong(2),
                                        new Photo(
                                                r.getString(3),
                                                r.getLong(4),
                                                url(r, "preview_medium_object_key"),
                                                r.getFloat(6),
                                                r.getFloat(7),
                                                r.getFloat(8),
                                                r.getFloat(9)),
                                        r.getString(10),
                                        r.getString(11),
                                        r.getBoolean(12)),
                        parameters);
        if (rows.isEmpty()) return List.of();
        var groups =
                rows.stream().map(Observation::person).filter(Objects::nonNull).distinct().toList();
        Map<String, Person> people =
                groups.isEmpty()
                        ? Collections.emptyMap()
                        : portraits(id, null, groups).stream()
                                .collect(Collectors.toMap(Person::id, Function.identity()));
        return rows.stream()
                .map(
                        row -> {
                            Photo photo = row.photo();
                            return new Face(
                                    row.id(),
                                    row.revision(),
                                    photo.assetId(),
                                    photo.memoryId(),
                                    photo.previewUrl(),
                                    photo.x(),
                                    photo.y(),
                                    photo.w(),
                                    photo.h(),
                                    people.get(row.person()),
                                    row.category(),
                                    row.hasFace());
                        })
                .toList();
    }

    MemoryPreviewChunkResponse photos(
            long id,
            Long album,
            String person,
            MemoryPreviewMediaType type,
            String cursor,
            int size,
            MemoryDates.Bounds dates,
            RequestActor actor) {
        var state = access.read(id, actor);
        if (type == MemoryPreviewMediaType.VIDEO
                || person.isBlank()
                || person.length() > 36
                || (person.startsWith("category:")
                        && !CATEGORY_LABELS.containsKey(person.substring("category:".length()))))
            throw new InvalidFaceRequest();
        return feed.load(
                id, internalAlbum(id, album), person, state.revision(), cursor, size, dates);
    }
}
