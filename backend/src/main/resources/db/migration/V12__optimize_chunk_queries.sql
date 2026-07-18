-- US-OPT-05: these indexes support the bounded album-summary and preview-feed queries.
-- They deliberately match the collection/deletion filters before their stable ordering keys.
DROP INDEX idx_memories_collection_deleted_created ON memories;

CREATE INDEX idx_memories_active_feed
    ON memories (collection_id, deleted_at, created_at DESC, id DESC);

CREATE INDEX idx_memories_deleted_feed
    ON memories (collection_id, deleted_at DESC, id DESC);

CREATE INDEX idx_memory_albums_album_memory
    ON memory_albums (album_id, memory_id);

CREATE INDEX idx_memory_assets_memory_ready_created
    ON memory_assets (memory_id, status, created_at, id);
