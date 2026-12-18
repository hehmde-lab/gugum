alter table albums add column cover_asset_id varchar(36);
alter table albums add constraint fk_albums_cover_asset
    foreign key (cover_asset_id) references memory_assets(id) on delete set null;

create index idx_albums_cover_asset on albums (cover_asset_id);
