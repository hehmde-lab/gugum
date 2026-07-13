create table app_users (
    id bigint not null auto_increment primary key,
    email varchar(320) not null unique,
    password_hash varchar(255) not null,
    role varchar(20) not null,
    enabled boolean not null
);

alter table memories add column created_by_email varchar(320) not null default 'unknown@legacy';
