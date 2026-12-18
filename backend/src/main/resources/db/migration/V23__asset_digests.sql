alter table memory_assets add column sha256 bytea check (octet_length(sha256) = 32);
alter table memory_assets add column digest_retry_at timestamp(6);
alter table memory_assets add column digest_failures integer not null default 0;
