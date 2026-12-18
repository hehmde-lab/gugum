-- Counters survive erasure. A stale picker or worker must never re-authorize a photo.
alter table memory_collections add column face_enabled boolean not null default false;
alter table memory_collections add column face_generation bigint not null default 0;
alter table memory_collections add column face_revision bigint not null default 0;
alter table memory_collections add constraint private_faces_only check (not is_global or not face_enabled);
alter table memory_assets add column face_revision bigint not null default 0;

create table face_scans (
    collection_id bigint not null references memory_collections(id),
    asset_id varchar(36) primary key references memory_assets(id) on delete cascade,
    revision bigint not null,
    status varchar(16) not null check (status in ('QUEUED', 'DONE', 'FAILED', 'EXCLUDED')),
    queued_at timestamp with time zone not null default current_timestamp,
    attempts integer not null default 0,
    last_attempt_at timestamp with time zone,
    unique (collection_id, asset_id)
);

create index face_scans_pending on face_scans(status, queued_at);

create table face_people (
    collection_id bigint not null references memory_collections(id),
    id varchar(36) primary key,
    name varchar(100) not null,
    unique (collection_id, id)
);

create table face_observations (
    collection_id bigint not null,
    id varchar(36) primary key,
    asset_id varchar(36) not null,
    x real not null check (x >= 0 and x <= 1),
    y real not null check (y >= 0 and y <= 1),
    w real not null check (w > 0 and x + w <= 1.00001),
    h real not null check (h > 0 and y + h <= 1.00001),
    model varchar(128) not null,
    embedding bytea not null,
    person_id varchar(36),
    suggested_person_id varchar(36),
    revision bigint not null default 0,
    matched_revision bigint not null default -1,
    created_at timestamp with time zone not null default current_timestamp,
    check (person_id is null or suggested_person_id is null),
    foreign key (collection_id, asset_id) references face_scans(collection_id, asset_id) on delete cascade,
    foreign key (collection_id, person_id) references face_people(collection_id, id),
    foreign key (collection_id, suggested_person_id) references face_people(collection_id, id)
);

create index face_observations_person on face_observations(collection_id, person_id, asset_id);
create index face_observations_asset on face_observations(asset_id);

create table face_rejections (
    face_id varchar(36) not null references face_observations(id) on delete cascade,
    person_id varchar(36) not null references face_people(id) on delete cascade,
    primary key (face_id, person_id)
);
