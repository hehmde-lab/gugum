-- Zero means the worker has not completed a versioned pass yet. Only the
-- recognition worker knows which algorithm version to apply.
alter table memory_collections add column grouping_version integer not null default 0
    check (grouping_version >= 0);

-- Checkpoint individual groups so an interrupted collection can resume.
alter table face_people add column grouping_version integer not null default 0
    check (grouping_version >= 0);

create index face_people_grouping_version on face_people (collection_id, grouping_version);
