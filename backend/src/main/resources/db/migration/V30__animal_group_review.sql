-- Both ends must exist in the same collection. A group that disappears in
-- a merge or when its last photo is trashed cannot leave a dangling review.
create table animal_group_suggestions (
    collection_id bigint not null,
    person_id varchar(36) not null,
    target_id varchar(36) not null,
    score double precision not null check (score >= 0 and score <= 1),
    primary key (collection_id, person_id, target_id),
    check (person_id <> target_id),
    foreign key (collection_id, person_id) references face_people(collection_id, id) on delete cascade,
    foreign key (collection_id, target_id) references face_people(collection_id, id) on delete cascade
);
create index animal_suggestions_target on animal_group_suggestions(collection_id, target_id);

-- A decision survives suggestion refreshes and worker version changes.
create table animal_group_rejections (
    collection_id bigint not null,
    person_id varchar(36) not null,
    target_id varchar(36) not null,
    primary key (collection_id, person_id, target_id),
    check (person_id <> target_id),
    foreign key (collection_id, person_id) references face_people(collection_id, id) on delete cascade,
    foreign key (collection_id, target_id) references face_people(collection_id, id) on delete cascade
);
create index animal_rejections_target on animal_group_rejections(collection_id, target_id);
