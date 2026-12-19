-- A missing date is a valid result. Do not keep downloading undated photos.
alter table memory_assets add column capture_checked boolean not null default false;
