-- The test database lacks PostgreSQL expression indexes.
create index idx_memories_active_date
    on memories (collection_id, (coalesce(captured_at, created_at)) desc, id desc)
    where deleted_at is null;

drop index idx_memories_active_feed;
