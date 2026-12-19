create index idx_memories_active_media_date
    on memories (collection_id, (coalesce(captured_at, file_modified_at, created_at)) desc, id desc)
    where deleted_at is null;

drop index idx_memories_active_date;
