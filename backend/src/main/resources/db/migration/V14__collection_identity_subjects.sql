alter table memory_collections add column created_by_subject varchar(128) null;
alter table collection_access_grants add column user_subject varchar(128) null;
