-- Local filesystem times cannot be inferred for files already stored.
alter table memory_assets add column file_modified_at timestamp(6);
alter table memories add column file_modified_at timestamp(6);
