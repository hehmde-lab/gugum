-- Keep the scheduled scan cheap once the existing library has been checked.
create index idx_asset_pending_capture on memory_assets (id)
    where status = 'READY' and not capture_checked and captured_at is null
      and content_type like 'image/%';
