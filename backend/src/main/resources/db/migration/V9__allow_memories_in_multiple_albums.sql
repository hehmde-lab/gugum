create table memory_albums (
    memory_id bigint not null,
    album_id bigint not null,
    primary key (memory_id, album_id),
    constraint fk_memory_albums_memory foreign key (memory_id) references memories(id),
    constraint fk_memory_albums_album foreign key (album_id) references albums(id)
);

insert into memory_albums (memory_id, album_id)
select id, album_id from memories;

alter table memories drop foreign key fk_memories_album;
alter table memories drop column album_id;
