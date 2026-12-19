-- Distinguish fresh scans from unassigned observations waiting for review.
-- The worker can also retain an internal group for a single detection. The
-- API derives its visibility from live membership and manual decisions.
alter table face_observations add column review_pending boolean not null default false;
alter table face_observations add column fallback_face boolean not null default false;
create index face_observations_review on face_observations (collection_id, review_pending, created_at, id);
