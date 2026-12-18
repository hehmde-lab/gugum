# People and animals in private collections

[US-PEOPLE-01](user-stories.md#us-people-01--find-photos-of-someone-in-a-private-collection) covers the family workflow. The [application declaration](../platform-values.yaml) schedules one separate component, `face-recognition`. Deploying the API alone allows photos to enter the queue without processing them.

## Using «Люди й тварини»

1. The private collection owner opens «Люди й тварини» and chooses «Вибрати фото». Select up to 100 ready photos and confirm permission from the people pictured or their guardians. Changing the selection resets confirmation. Newly uploaded photos and previous face-only selections require explicit selection for expanded processing.
2. After processing, anyone with collection access, including future grantees, can browse photos with people, animals, or both together. Animal filters cover birds, cats, dogs, horses, sheep, cows, elephants, bears, zebras and giraffes. The detector can miss subjects or misclassify them. Folding the panel keeps the active filter and «Зняти фільтр» accessible.
3. The owner chooses «Перевірити підказки» to name a person or pet or select an existing name in the same category. Start with a clear example. On the next run, Gugum can suggest that individual in other photos. Similar clothing, backgrounds or markings may be misleading. Confirm, reject or skip a suggestion. Only confirmed names appear in shared search. Two individuals can have the same name. Tags have no effect on accounts or permissions.
4. Correct a name or dismiss an incorrect detection from the viewer. Confirming a rescan immediately removes **all** existing names and detections for the selected photos and queues fresh processing.
5. Owners can exclude a photo, forget a person or pet, or disable recognition. Forgetting affects the entire collection, including photos where that name is an uncertain second or third choice. It excludes the linked photos and removes **all** their tags. Reject incorrect candidates first to keep those photos in the results. Forgetting cannot find every unlabelled appearance. Use collection-wide erasure if the scope is uncertain. Exclusions survive trash and restore until explicit re-inclusion. Disabling erases recognition data including exclusions and leaves the original photos alone.

## Reviewing possible matches

Choose a named person or pet to see «Можливі збіги». Only the owner sees this section. It lists unresolved detections within the current album and excludes photos already confirmed for that name. A single photo can have several subjects to review. Possible matches do not increase the confirmed photo count.

| Review state | Owner action |
| --- | --- |
| Сильний збіг | Compare the single proposed name with the reference photo. Confirm it, reject it or choose a different name. |
| Непевний збіг | Compare up to three candidates. If the face points to one person and clothing to another, the detection appears in both galleries for review. Rejecting one candidate leaves the others unconfirmed. |
| Збігів не знайдено | Open «Перевірити підказки» to name the subject manually. A detection with no candidate still appears in category searches. |

Confirmation removes the detection from all possible-match lists and adds it to the selected name's confirmed results. Dismiss an incorrect detection to remove the detection itself. Rejected names stay suppressed for that observation. A rescan creates new observations.

The [access checks](../backend/src/main/java/com/gugum/familyservice/memory/FaceAccess.java) use Gugum's existing local or platform identity and collection permissions. The global family collection is excluded. Only the private collection owner can manage recognition data. A contributor can still trash a memory. This immediately removes all its recognition results, even if the memory is later restored. Previously issued signed reads expire on their existing schedule.

## Scheduled and manual processing

At 03:00 UTC Kubernetes starts one [worker](../face-recognition/worker.py) with no Service or gateway route. A delayed start has a 15-minute allowance. The CronJob forbids overlapping scheduled runs. Kubernetes stops each Job after an hour. The worker stops accepting work after 55 minutes.

When [manual runs in Atlas](https://github.com/hehmde-lab/home-platform/blob/main/docs/platform-chart.md#manual-runs) are enabled, the platform administrator can open **Gugum → face-recognition**, select **Run now** and confirm. Atlas starts one pass without changing the schedule or granting the administrator access to photos. Only owner-selected photos are eligible.

Both paths use the same PostgreSQL session advisory lock. A second worker exits successfully without processing while the lock is held. A completed Job can also mean the queue was empty. Each pass includes selections queued before its database start time. A failed attempt can retry only after the next 03:00 UTC boundary, even if the administrator starts several Jobs in succession. Each photo commits separately.

- The [queue](../face-recognition/queue_store.py) checks the UTC cutoff, private collection, active memory and selected asset revision. It checks eligibility again around the storage read and at publication. Late work cannot recreate erased observations. Pending previews wait. Processing failures retry on later nights, up to three attempts. The owner can requeue failed photos. No browser needs to stay open.
- The worker reads a size-limited 1280 px WebP preview from private Silo via S3. [YuNet](https://github.com/opencv/opencv_zoo/tree/main/models/face_detection_yunet) detects faces and landmarks on a copy scaled to at most 640 px. [SFace](https://github.com/opencv/opencv_zoo/tree/main/models/face_recognition_sface) extracts a unit vector from each aligned face on the full preview. Small faces may be missed. No crops are stored. The [image build](../face-recognition/Dockerfile) checks the model and licence hashes. Runtime inference is local.
- [NanoDet](https://github.com/opencv/opencv_zoo/tree/main/models/object_detection_nanodet) detects people and animals even without a visible face. The [subject encoder](../face-recognition/subjects.py) pairs a face with a body only when the association is unambiguous. It uses [DINOv2 Small](https://huggingface.co/facebook/dinov2-small) via ONNX Runtime to describe the appearance of sufficiently large subjects. The worker retains at most 64 observations per photo. See [model notices](../face-recognition/MODEL-NOTICES.md).
- PostgreSQL stores normalized boxes, categories, names, rejection pairs, revisions and recognition vectors. The worker writes face and appearance vectors as unencrypted little-endian float32 values. Anyone with read access to these columns or an unprotected database export can read the vectors. Restrict database access and protect storage and backup copies separately. The API does not return the vectors.
- After 30 days the next successful cleanup removes unconfirmed vectors and suggestions. Unnamed boxes and categories remain searchable until removed. A name added after expiry is searchable but provides no comparison example. Confirmed vectors persist until removal. Legacy face-only unknowns expire completely after 30 days.
- The worker compares each unresolved subject with up to five recent confirmed examples per individual from the same collection, category and compatible model, excluding the same photo. For each model it keeps names meeting the [cosine similarity thresholds](../face-recognition/recognition.py) of 0.55 for faces or 0.78 for appearance and less than 0.10 behind the best score. It alternates between the two lists starting with faces, drops duplicates and rejected names, and keeps up to three candidates. Scores remain internal.
- A strong match requires one unambiguous identity with a lead of at least 0.10 over any runner-up. Face evidence takes priority when comparable. Disagreement, close scores and appearance matches with weak comparable face evidence go to uncertain review. Confidence is evaluated before removing rejections. No model trains on family photos.

## Deployment

**Enabling or withdrawing manual runs** changes the application's admission policies. Set `components.face-recognition.cronJob.allowManualRun` to `true` to enable or `false` to withdraw. For either change, [register with routes closed](https://github.com/hehmde-lab/home-platform/blob/main/docs/application-chart.md), verify the installed guards and gateway access controls, then activate the same release inputs. If routes are active, schedule downtime and pass `--allow-route-downtime` to registration.

Use the [Gugum release procedure](../README.md#gugum-release-inputs) and a Home Platform application chart supporting `cronJob.allowManualRun`. Verify the selected chart renders `gugum-face-recognition` as a CronJob with no Deployment or Service. Older charts can reject the new field or ignore the schedule and restart the worker continuously. Keep the three image digests together. Start from a verified database and media backup. Stop the previous worker before upgrading. The backend applies [Flyway V15](../backend/src/main/resources/db/migration/V15__private_collection_faces.sql), [V16](../backend/src/main/resources/db/migration/V16__recognize_people_and_animals.sql) and [V17](../backend/src/main/resources/db/migration/V17__ranked_recognition_candidates.sql). Never run migrations in the worker.

V16 retires old pending face-only selections. V17 preserves existing single suggestions as strong matches and schedules unresolved, eligible vectors for comparison during the next nightly pass. The worker requires expanded consent for both new comparisons and their reference examples. Old confirmed names remain available. Expired vectors require a fresh, explicitly confirmed scan to produce new candidates.

Wait for the V17 migration and the rollout of every backend replica before starting the new worker. Older API versions cannot clear lower-ranked candidates after a correction. During rollback, keep the older API from accepting recognition edits while ranked results exist.

The worker receives the same restricted Gugum database and media credentials as the API. The media credential is application-scoped and permits writes, although the worker only reads previews. It receives no gateway, bootstrap or platform administrator settings. Review the workload image and network policies accordingly.

**Upgrading from an encrypted worker.** The current worker requires no recognition key or schema change. Deploy the worker image and its matching values together. An older worker still needs its original Secret, so retain any existing key for rollback or recovery of older backups.

The worker uses model IDs ending in `+f32le` for new vectors. It skips older encrypted vectors when making suggestions. The upgrade leaves existing tags, detections, consent and exclusions in place. Previously confirmed names remain searchable. Normal expiry and erasure still apply.

To give an existing name a new reference, label a newly processed photo of that person or pet. To process an older photo again, the owner must explicitly confirm a rescan. **Rescanning removes every tag and detection on the selected photo**, so the owner must review it again.

After deployment, verify the schedule and Job outcome without printing credentials or private data.

```bash
kubectl -n gugum get cronjob gugum-face-recognition
kubectl -n gugum get jobs --sort-by=.metadata.creationTimestamp
```

Check that the Job finishes and owner queue counts advance. A failed Job may have committed part of the batch. Fix the cause and let the next run resume. On rollback, stop processing before rolling back application components. Retain the migrations. An older worker cannot use the new vectors. Before reopening an isolated backup restore, reconcile erasures since the backup or erase restored recognition data and reset consent. Live deletion does not recall downloaded files or remove old backup copies.

## API

Paths are relative to [Gugum's API prefix](../README.md#api-overview). `C` means `/collections/{collectionId}`. See [the controller](../backend/src/main/java/com/gugum/familyservice/memory/FaceController.java) for request shapes.

| Operation | Scope |
| --- | --- |
| `GET C/people?albumId=…`, `GET C/face-tags?assetId=…` | Confirmed names and automatic categories with distinct counts. Only the owner receives queue counts and individual review details. |
| `GET C/memories/previews?personId=…` | Choose a confirmed ID or a filter such as `category:person`, `category:animal`, `category:both` or `category:dog`. Cursors are scoped to the collection, filter, revision and album. |
| `GET C/face-scan-candidates?page=…`, `POST C/face-scans` | Owner submits `detectPeopleAndAnimals: true`, generation and selected asset revisions with explicit enablement or re-inclusion. Replacing completed results also requires `rescan: true` and the current `resultRevision` for each affected asset. HTTP 204 acknowledges queueing. |
| `GET C/face-reviews?page=…&personId=…&albumId=…` | Owner-only review with level, ranked candidates and total detections. Omit both optional filters for collection-wide review. |
| `PUT C/faces/{faceId}/decision` | Owner submits a versioned decision with a specific `personId` for `CONFIRM` or `REJECT`. Refresh on conflict. |
| `DELETE C/face-scans/assets/{assetId}`, `DELETE C/people/{personId}`, `DELETE C/face-recognition` | Exclude a photo, forget a person or pet, or disable and erase. |

## Verification

Install the worker dependencies in the test environment. From the repository root run the following with Docker and a disposable PostgreSQL 16 database. The integration tests create an isolated schema, apply the migrations and drop that schema on completion. Use a test-only connection in `TEST_FACE_DSN` reachable from the test container. Never use a production database. The container image includes all four models.

```bash
docker build -t gugum-face-test face-recognition
docker run --rm --cpus=2 --memory=1g --entrypoint python \
  -e TEST_FACE_DSN -e TEST_MIGRATIONS=/migration -e PYTHONPATH=/worker:/packages \
  -v "$PWD/backend/src/main/resources/db/migration:/migration:ro" \
  -v "$PWD/face-recognition/tests:/tests:ro" \
  gugum-face-test -m unittest discover -s /tests
```

Without `TEST_FACE_DSN` the database tests skip. The host-only suite also skips model loading when the files are absent. Test an authenticated image upload, signed download, queueing, owner review, viewer denial of writes, filtering, trash, restore and erasure in an isolated stack.

**Owner-only suggestions are enabled in the application configuration.** Set `components.face-recognition.config.env.FACE_SUGGESTIONS_ENABLED` to `"false"` to stop generating new suggestions. Detection, manual naming and filtering remain available. Disable recognition in the collection to erase existing results.

Synthetic tests check the integration. To measure accuracy, evaluate a consented holdout set on the target CPU, keeping examples from the same occasion together. Include different ages, lighting, clothing changes, groups, similar pets and individuals absent from the references. Record missed detections, incorrect categories, precision and abstentions separately for faces, people without faces and animals. Measure peak memory, time per photo, queue recovery and browsing under the 2 CPU and 1 GiB worker limits. ARM64 build success alone cannot establish Raspberry Pi throughput.
