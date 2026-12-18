-- Identical files are allowed. Older uploads may only have an expected length.
create index idx_asset_digest on memory_assets
    ((coalesce(uploaded_size_bytes, expected_size_bytes)), sha256)
    where status = 'READY' and sha256 is not null;

create index idx_asset_missing_digest on memory_assets (id)
    where status = 'READY' and sha256 is null;
