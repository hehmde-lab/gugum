create table memory_collections (
    id bigint not null auto_increment primary key,
    name varchar(255) not null,
    description varchar(1000) null,
    created_by_email varchar(320) not null,
    is_global boolean not null,
    created_at timestamp(6) not null default current_timestamp(6)
);

insert into memory_collections (id, name, description, created_by_email, is_global)
values (1, 'Family memories', 'Default collection shared by the family.', 'system@gugum.local', true);

alter table memories add column collection_id bigint null;
update memories set collection_id = 1 where collection_id is null;
alter table memories add constraint fk_memories_collection foreign key (collection_id) references memory_collections(id);

create table collection_access_grants (
    id bigint not null auto_increment primary key,
    collection_id bigint not null,
    user_email varchar(320) null,
    role varchar(20) null,
    permission varchar(20) not null,
    created_at timestamp(6) not null default current_timestamp(6),
    constraint fk_collection_access_grants_collection foreign key (collection_id) references memory_collections(id)
);
