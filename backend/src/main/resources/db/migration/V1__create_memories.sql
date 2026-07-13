create table memories (
    id bigint not null auto_increment primary key,
    title varchar(255) not null,
    content varchar(4000) not null,
    created_by_role varchar(20) not null
);
