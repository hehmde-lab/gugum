-- Legacy memories retain their addition date as the browsing fallback.
alter table memories add column captured_at timestamp(6);
alter table memories add column capture_time_unzoned boolean not null default false;
alter table memory_assets add column captured_at timestamp(6);
alter table memory_assets add column capture_time_unzoned boolean;
alter table memory_assets add column width integer;
alter table memory_assets add column height integer;
alter table memory_assets add column duration_ms bigint;
alter table memory_assets add column camera_make varchar(128);
alter table memory_assets add column camera_model varchar(128);
