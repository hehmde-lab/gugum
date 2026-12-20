package com.gugum.familyservice.memory;

import com.gugum.familyservice.album.Album;
import com.gugum.familyservice.album.AlbumRepository;
import com.gugum.familyservice.collection.RequestActor;
import jakarta.validation.constraints.*;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

@Service
class SyncAssignments {
    record Device(@NotNull UUID id, @NotBlank @Size(max = 120) String label) {}

    record Target(long id, String name) {}

    record Mapping(
            @NotNull UUID installationId,
            @NotNull UUID sourceId,
            @NotBlank @Size(max = 120) String label,
            Long albumId,
            @Size(max = 255) String newAlbumName) {}

    record Change(@Positive long revision, @NotNull Boolean enabled) {}

    record Assignment(
            UUID id,
            UUID installationId,
            UUID sourceId,
            String label,
            long albumId,
            boolean enabled,
            long revision,
            Instant lastImport) {}

    record State(
            long collectionId,
            List<Target> albums,
            List<Device> installations,
            List<Assignment> assignments) {}

    record Destination(long collectionId, long albumId) {}

    private final JdbcTemplate db;
    private final AlbumRepository albums;

    SyncAssignments(JdbcTemplate db, AlbumRepository albums) {
        this.db = db;
        this.albums = albums;
    }

    // Lock the owner's collection for short mutations only. Never hold this across media I/O.
    private long phone(RequestActor actor, boolean lock) {
        var ids =
                db.queryForList(
                        "select id from memory_collections where phone_owner_id=?"
                                + (lock ? " for update" : ""),
                        Long.class,
                        actor.accountId());
        if (ids.size() != 1) throw new AccessDeniedException("No phone collection");
        return ids.getFirst();
    }

    static ResponseStatusException conflict() {
        return new ResponseStatusException(HttpStatus.CONFLICT);
    }

    private static ResponseStatusException missing() {
        return new ResponseStatusException(HttpStatus.NOT_FOUND);
    }

    private static Assignment read(ResultSet r, int row) throws SQLException {
        var time = r.getTimestamp("last_import");
        return new Assignment(
                r.getObject("id", UUID.class),
                r.getObject("installation_id", UUID.class),
                r.getObject("source_id", UUID.class),
                r.getString("label"),
                r.getLong("album_id"),
                r.getBoolean("enabled"),
                r.getLong("revision"),
                time == null ? null : time.toInstant());
    }

    private static final String ACTIVE =
            """
 select a.* from sync_assignments a join sync_installations i on a.installation_id=i.id
 where i.owner_id=? and i.disconnected_at is null and a.disconnected_at is null
 """;

    State state(RequestActor actor) {
        long collection = phone(actor, false);
        return new State(
                collection,
                db.query(
                        "select id,name from albums where collection_id=? and not is_no_album order by id",
                        (r, n) -> new Target(r.getLong(1), r.getString(2)),
                        collection),
                db.query(
                        "select id,label from sync_installations where owner_id=? and disconnected_at is null order by id",
                        (r, n) -> new Device(r.getObject(1, UUID.class), r.getString(2)),
                        actor.accountId()),
                db.query(ACTIVE + " order by a.id", SyncAssignments::read, actor.accountId()));
    }

    @Transactional
    public Device register(RequestActor actor, Device device) {
        phone(actor, true);
        if (db.update(
                        "update sync_installations set label=?,last_contact=current_timestamp where owner_id=? and id=? and disconnected_at is null",
                        device.label(),
                        actor.accountId(),
                        device.id())
                == 0) {
            try {
                db.update(
                        "insert into sync_installations(id,owner_id,label) values (?,?,?)",
                        device.id(),
                        actor.accountId(),
                        device.label());
            } catch (org.springframework.dao.DuplicateKeyException e) {
                throw conflict();
            }
        }
        return device;
    }

    @Transactional
    public Assignment create(RequestActor actor, Mapping m) {
        long collection = phone(actor, true);
        if ((m.albumId() == null) == (m.newAlbumName() == null)
                || m.newAlbumName() != null && m.newAlbumName().isBlank())
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        if (db.update(
                        "update sync_installations set last_contact=current_timestamp where owner_id=? and id=? and disconnected_at is null",
                        actor.accountId(),
                        m.installationId())
                != 1) throw missing();
        var existing =
                db.query(
                        "select * from sync_assignments where installation_id=? and source_id=?",
                        (r, n) -> {
                            var a = read(r, n);
                            if (r.getTimestamp("disconnected_at") != null
                                    || !a.label().equals(m.label())
                                    || !java.util.Objects.equals(
                                            m.newAlbumName(), r.getString("new_album_name"))
                                    || m.albumId() != null && a.albumId() != m.albumId())
                                throw conflict();
                            return a;
                        },
                        m.installationId(),
                        m.sourceId());
        if (!existing.isEmpty()) return existing.getFirst();
        Album album =
                m.albumId() == null
                        ? albums.saveAndFlush(
                                new Album(
                                        collection, m.newAlbumName().strip(), null, actor.email()))
                        : albums.lockNamedAlbum(m.albumId(), collection)
                                .orElseThrow(SyncAssignments::missing);
        UUID id = UUID.randomUUID();
        db.update(
                "insert into sync_assignments(id,installation_id,source_id,label,album_id,new_album_name) values(?,?,?,?,?,?)",
                id,
                m.installationId(),
                m.sourceId(),
                m.label(),
                album.getId(),
                m.newAlbumName());
        return find(actor, id);
    }

    private Assignment find(RequestActor actor, UUID id) {
        return db
                .query(ACTIVE + " and a.id=?", SyncAssignments::read, actor.accountId(), id)
                .stream()
                .findFirst()
                .orElseThrow(SyncAssignments::missing);
    }

    Destination destination(RequestActor actor, UUID id, long revision) {
        long collection = phone(actor, true);
        Assignment a = find(actor, id);
        if (!a.enabled() || a.revision() != revision) throw conflict();
        albums.lockNamedAlbum(a.albumId(), collection).orElseThrow(SyncAssignments::missing);
        return new Destination(collection, a.albumId());
    }

    @Transactional
    public Assignment change(RequestActor actor, UUID id, Change change) {
        phone(actor, true);
        if (find(actor, id).revision() != change.revision()) throw conflict();
        db.update(
                "update sync_assignments set enabled=?,revision=revision+1 where id=?",
                change.enabled(),
                id);
        return find(actor, id);
    }

    private static final String DISCONNECT =
            "update sync_assignments set enabled=false,revision=revision+1,album_id=null,disconnected_at=current_timestamp where disconnected_at is null and ";

    @Transactional
    public void disconnect(RequestActor actor, UUID id, long revision) {
        phone(actor, true);
        if (find(actor, id).revision() != revision) throw conflict();
        db.update(DISCONNECT + "id=?", id);
    }

    @Transactional
    public void forget(RequestActor actor, UUID id) {
        phone(actor, true);
        if (db.update(
                        "update sync_installations set disconnected_at=current_timestamp where owner_id=? and id=? and disconnected_at is null",
                        actor.accountId(),
                        id)
                != 1) throw missing();
        db.update(DISCONNECT + "installation_id=?", id);
    }
}
