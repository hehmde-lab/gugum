alter table albums add column is_no_album boolean not null default false;

update albums
set is_no_album = true
where name = 'Спогади без альбому';

insert into albums (collection_id, name, description, created_by_email, is_no_album)
select collections.id, 'Спогади без альбому', null, collections.created_by_email, true
from memory_collections collections
where not exists (
    select 1 from albums where albums.collection_id = collections.id and albums.is_no_album = true
);
