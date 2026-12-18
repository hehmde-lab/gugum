-- The old picker authorized only faces. Require another explicit selection
-- before processing any pending work with the expanded detector.
-- Old API replicas can continue inserting rows during rollout. They never
-- confer consent just by writing a job after this migration.
alter table face_scans add column expanded_consent boolean not null default false;
update memory_assets set face_revision=face_revision+1
    where id in (select asset_id from face_scans where status='QUEUED');
update face_scans set status='FAILED',revision=revision+1 where status='QUEUED';

-- Existing observations are human faces. Appearance vectors use a separate model
-- and compare only within their category. Neither vector is needed to keep a tag.
alter table face_people add column category varchar(16) not null default 'person';
alter table face_people add constraint valid_subject_category check (
    category in ('person','bird','cat','dog','horse','sheep','cow','elephant','bear','zebra','giraffe')
);
alter table face_people add constraint named_subject_category unique (collection_id,id,category);

alter table face_observations add column category varchar(16) not null default 'person';
alter table face_observations alter column embedding drop not null;
alter table face_observations add column appearance_embedding bytea;
alter table face_observations add column appearance_model varchar(128);
alter table face_observations add constraint valid_observation_category check (
    category in ('person','bird','cat','dog','horse','sheep','cow','elephant','bear','zebra','giraffe')
);
alter table face_observations add constraint valid_subject_vectors check (
    (embedding is null or category='person')
    and (appearance_embedding is null) = (appearance_model is null)
    and (suggested_person_id is null or embedding is not null or appearance_embedding is not null)
);
alter table face_observations add constraint same_category_name
    foreign key (collection_id,person_id,category) references face_people(collection_id,id,category);
alter table face_observations add constraint same_category_suggestion
    foreign key (collection_id,suggested_person_id,category) references face_people(collection_id,id,category);
create index face_observations_category on face_observations(collection_id,category,asset_id);

-- Use the same classification for counts and filtered results. The
-- caller applies album, access and active scan checks and deduplicates assets.
create view detection_categories as
    select id,category from face_observations
    union all
    select id,'animal' from face_observations where category<>'person'
    union all
    select animal.id,'both' from face_observations animal
    where animal.category<>'person' and exists (
        select 1 from face_observations human
        where human.collection_id=animal.collection_id and human.asset_id=animal.asset_id
          and human.category='person'
    );
