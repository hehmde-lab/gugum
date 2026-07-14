insert into albums (collection_id, name, description, created_by_email)
select id, 'Спогади без альбому', 'Автоматично створений альбом для наявних спогадів.', created_by_email
from memory_collections;

update memories
set album_id = (
    select id from albums
    where albums.collection_id = memories.collection_id
      and albums.name = 'Спогади без альбому'
)
where album_id is null;

alter table memories modify column album_id bigint not null;
