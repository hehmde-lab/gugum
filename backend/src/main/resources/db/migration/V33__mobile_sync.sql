create table sync_installations (
    id uuid primary key,
    owner_id bigint not null references app_users(id),
    label varchar(120) not null,
    last_contact timestamp with time zone not null default current_timestamp,
    disconnected_at timestamp with time zone
);

create table sync_assignments (
    id uuid primary key,
    installation_id uuid not null references sync_installations(id),
    source_id uuid not null,
    label varchar(120) not null,
    album_id bigint references albums(id),
    new_album_name varchar(255),
    enabled boolean not null default true,
    revision bigint not null default 1,
    last_import timestamp with time zone,
    disconnected_at timestamp with time zone,
    unique (installation_id, source_id),
    check ((disconnected_at is null and album_id is not null) or
           (disconnected_at is not null and album_id is null and not enabled))
);
create index sync_assigned_album on sync_assignments(album_id);

-- Destination and memory identifiers survive deletion to suppress automatic reimports.
create table sync_receipts (
    assignment_id uuid not null references sync_assignments(id),
    request_id uuid not null,
    revision bigint not null,
    destination_id bigint not null,
    filename varchar(255) not null,
    content_type varchar(100) not null,
    size_bytes bigint not null check(size_bytes > 0),
    sha256 bytea,
    memory_id bigint,
    asset_id varchar(36),
    started_at timestamp with time zone not null default current_timestamp,
    completed_at timestamp with time zone,
    primary key (assignment_id, request_id)
);
create index sync_fingerprints on sync_receipts(destination_id, size_bytes, sha256);

-- Inserted before streaming, removed in the same transaction that adopts an object.
create table sync_staging (
    object_key varchar(512) primary key,
    created_at timestamp with time zone not null default current_timestamp
);
