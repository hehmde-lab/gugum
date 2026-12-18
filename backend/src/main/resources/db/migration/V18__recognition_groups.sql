-- Existing names are user-provided. Only the worker creates unnamed groups.
alter table face_people add column placeholder boolean not null default false;

-- Earlier face-only passes never looked for bodies or animals. Keep their
-- results visible until the worker has successfully added the missing subjects.
alter table face_scans add column needs_expansion boolean not null default false;
update face_scans set needs_expansion=true, last_attempt_at=null
where status='DONE' and not expanded_consent;
