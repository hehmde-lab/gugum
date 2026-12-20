-- Only the system phone collection has a phone_owner_id. Ordinary names remain unrestricted.
alter table memory_collections add column phone_owner_id bigint unique references app_users(id);
alter table memory_collections add constraint phone_private check (phone_owner_id is null or not is_global);

insert into memory_collections(name, created_by_email, created_by_subject, is_global, phone_owner_id)
select 'З телефона', email, external_subject, false, id from app_users;

insert into albums(collection_id, name, created_by_email, is_no_album)
select id, 'Спогади без альбому', created_by_email, true
from memory_collections where phone_owner_id is not null;
