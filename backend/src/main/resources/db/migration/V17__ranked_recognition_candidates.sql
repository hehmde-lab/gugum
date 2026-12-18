alter table face_observations add constraint observation_category unique (collection_id,id,category);

-- Scores and vectors stay out of the review API. Snapshot the observation revision
-- so results from an earlier decision or matcher can never become current again.
create table face_candidates (
    collection_id bigint not null,
    face_id varchar(36) not null,
    person_id varchar(36) not null,
    category varchar(16) not null,
    position_index integer not null check (position_index between 1 and 3),
    level varchar(16) not null check (level in ('STRONG','UNCERTAIN')),
    observation_revision bigint not null,
    primary key (face_id,person_id),
    unique (face_id,position_index),
    check (level <> 'STRONG' or position_index=1),
    foreign key (collection_id,face_id,category)
        references face_observations(collection_id,id,category) on delete cascade,
    foreign key (collection_id,person_id,category)
        references face_people(collection_id,id,category) on delete cascade
);

create index face_candidates_gallery on face_candidates(collection_id,person_id,face_id);

-- A single legacy suggestion is a strong candidate. During a rolling upgrade
-- the earlier matcher may still publish its single-column result. Never combine
-- that value with an older ranked list, or resurrect a rejected pairing.
create view active_face_candidates as
    select f.collection_id, f.id as face_id, f.suggested_person_id as person_id,
           1 as position_index, 'STRONG' as level
    from face_observations f
    where f.person_id is null and f.suggested_person_id is not null
      and not exists (select 1 from face_rejections r
                      where r.face_id=f.id and r.person_id=f.suggested_person_id)
    union all
    select c.collection_id,c.face_id,c.person_id,c.position_index,c.level
    from face_candidates c
    join face_observations f on f.id=c.face_id and f.revision=c.observation_revision
    join face_scans s on s.asset_id=f.asset_id
    where f.person_id is null and f.suggested_person_id is null and s.expanded_consent
      and (f.embedding is not null or f.appearance_embedding is not null)
      and not exists (select 1 from face_rejections r
                      where r.face_id=c.face_id and r.person_id=c.person_id);

update face_observations set matched_revision=-1
where person_id is null and (embedding is not null or appearance_embedding is not null);
