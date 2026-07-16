ALTER TABLE memories ADD COLUMN deleted_at TIMESTAMP(6) NULL;
ALTER TABLE memories ADD COLUMN deleted_by_email VARCHAR(255) NULL;
ALTER TABLE memories ADD COLUMN purge_at TIMESTAMP(6) NULL;

CREATE INDEX idx_memories_collection_deleted_created
    ON memories (collection_id, deleted_at, created_at);

CREATE INDEX idx_memories_purge_at
    ON memories (purge_at);
