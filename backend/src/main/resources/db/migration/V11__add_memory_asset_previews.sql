ALTER TABLE memory_assets ADD COLUMN preview_status VARCHAR(32) NOT NULL DEFAULT 'NOT_REQUESTED';
ALTER TABLE memory_assets ADD COLUMN preview_small_object_key VARCHAR(512) NULL;
ALTER TABLE memory_assets ADD COLUMN preview_medium_object_key VARCHAR(512) NULL;

UPDATE memory_assets SET preview_status = 'PENDING' WHERE status = 'READY';

CREATE INDEX idx_memory_assets_preview_backfill
    ON memory_assets (status, preview_status, created_at, id);
