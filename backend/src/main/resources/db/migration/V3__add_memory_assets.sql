alter table memories add column created_at timestamp(6) not null default current_timestamp(6);

create table memory_assets (
    id varchar(36) not null primary key,
    memory_id bigint not null,
    object_key varchar(512) not null unique,
    original_filename varchar(512) not null,
    content_type varchar(255) not null,
    expected_size_bytes bigint not null,
    uploaded_size_bytes bigint null,
    status varchar(32) not null,
    created_at timestamp(6) not null default current_timestamp(6),
    constraint fk_memory_assets_memory foreign key (memory_id) references memories(id)
);
