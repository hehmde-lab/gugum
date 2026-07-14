create table albums (
    id bigint not null auto_increment primary key,
    collection_id bigint not null,
    name varchar(255) not null,
    description varchar(1000) null,
    created_by_email varchar(320) not null,
    created_at timestamp(6) not null default current_timestamp(6),
    constraint fk_albums_collection foreign key (collection_id) references memory_collections(id)
);

alter table memories add column album_id bigint null;
alter table memories add constraint fk_memories_album foreign key (album_id) references albums(id);
