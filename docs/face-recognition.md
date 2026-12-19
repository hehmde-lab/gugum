# People and animals in Gugum

[US-PEOPLE-01](user-stories.md#us-people-01--find-photos-of-someone-in-a-collection) covers this workflow. The [application declaration](../platform-values.yaml) schedules a separate worker that discovers ready photos and forms automatic groups.

## Using «Знайомі»

1. Open a collection, including Family memories. Ready photos are processed automatically. There is no photo selection or enablement step.
2. Select «Знайомі» beside «Альбоми» to browse people and pets. A label such as «Людина 1» or «Собака 1» identifies an unnamed group. You can also browse photos with people, animals or both. Album filters narrow the gallery. Each photo counts once per filter.
3. Review a group's photos and give the group a name. A rename or merge affects the whole collection, including other albums. Names need not be unique. After a grouping algorithm upgrade, the worker checks existing automatic groups once, even when there are no new photos. Reload an open page after the run to see updated groups and counts. If several groups still show the same individual, check the photos before combining them manually.
4. Open «Без групи» to review one detection at a time across the collection. Check the box in the photo and the close-up, especially in group photos. Choose one of up to three «Найближчі збіги» or use «Вибрати групу» to find another compatible group. Confirm the assignment, name a new group, or dismiss an incorrect detection. If there is no useful comparison evidence, manual choices remain available.
   For an ungrouped animal, choose «Порівняти з іншим фото». The first photo stays in place while you browse other ungrouped animals of the same species on different photos. Stored suggestions come first. Compare the marked regions and close-ups. Choose «Створити групу без імені» to confirm both photos together. The new group gets a numbered label and can be named later. Going back leaves both detections unchanged.
5. When «Схожі тварини» appears, compare the two groups side by side. Browse each group's photos, including photos outside the selected album. Choose «Різні тварини» to dismiss that pair or «Та сама тварина» and then «Об’єднати групи» to combine them across the collection. An album filter shows only pairs with both groups visible.
6. Correct individual detections that belong to someone else or dismiss a mistaken detection. Similar clothing, markings or backgrounds can cause mistakes.

Everyone with [view access](../backend/src/main/java/com/gugum/familyservice/memory/FaceAccess.java) can review and edit groups. This includes future viewers. Names confer no account privileges. Only people with permission to edit memories can trash them. Trashing removes recognition results immediately. Restored images are eligible for fresh processing. Existing signed reads expire on their normal schedule.

## Scheduled and manual processing

At 03:00 UTC Kubernetes starts one [worker](../face-recognition/worker.py) with no Service or gateway route. A delayed start has a 15-minute allowance. The CronJob forbids overlapping scheduled runs. Kubernetes stops each Job after an hour. The worker stops starting new photos after 50 minutes and reserves the last five minutes of its 55-minute budget for grouping.

When [manual runs in Atlas](https://github.com/hehmde-lab/home-platform/blob/main/docs/platform-chart.md#manual-runs) are enabled, the platform administrator can open **Gugum → face-recognition**, select **Run now** and confirm. Atlas starts one pass without changing the schedule or granting the administrator access to photos.

Both paths use the same PostgreSQL session advisory lock. A second worker exits successfully without processing while the lock is held. A completed Job can also mean the queue was empty. Each pass discovers images with ready previews at the start and resumes pending work. A failed attempt can retry only after the next 03:00 UTC boundary, even if the administrator starts several Jobs in succession. Each photo commits separately.

- The [queue](../face-recognition/queue_store.py) skips deleted memories, videos, unavailable previews and completed images, including those with no detections. It rechecks eligibility around the storage read and before publication. A photo whose preview becomes ready later enters a subsequent pass. Repeated failures are marked failed after three attempts and can retry automatically on later nights after new work.
- The worker reads a size-limited 1280 px WebP preview from private Silo via S3. [YuNet](https://github.com/opencv/opencv_zoo/tree/main/models/face_detection_yunet) detects faces and landmarks on a copy scaled to at most 640 px. [SFace](https://github.com/opencv/opencv_zoo/tree/main/models/face_recognition_sface) extracts a unit vector from each aligned face on the full preview. Small faces may be missed. No crops are stored. The [image build](../face-recognition/Dockerfile) checks the model and licence hashes. Runtime inference is local.
- [NanoDet](https://github.com/opencv/opencv_zoo/tree/main/models/object_detection_nanodet) detects people and animals even without a visible face. When it finds no animal but has a leading dog or cat score of at least 0.15, [Swift-YOLO](../face-recognition/pet_portraits.py) checks for a large portrait. Both detectors must agree on the species. Swift-YOLO must find a single unambiguous box covering at least 45% of each image dimension with a combined detector score of at least 0.75. This fallback leaves existing animal labels in place and applies to new scans. Completed photos are not reread.
- The [subject encoder](../face-recognition/subjects.py) pairs a face with a body only when the association is unambiguous. It uses [DINOv2 Small](https://huggingface.co/facebook/dinov2-small) via ONNX Runtime to describe the appearance of sufficiently large subjects. The worker retains at most 64 observations per photo. See [model notices](../face-recognition/MODEL-NOTICES.md).
- PostgreSQL stores normalized boxes, categories, names, rejection pairs, revisions and recognition vectors. The worker writes face and appearance vectors as unencrypted little-endian float32 values. Anyone with read access to these columns or an unprotected database export can read the vectors. Restrict database access and protect storage and backup copies separately. The API does not return the vectors.
- After 30 days the next cleanup removes comparison vectors for unassigned detections and unnamed groups. The group and photo links remain. Naming an expired group cannot recover those vectors. Named examples retain their vectors until removal.
- [Grouping](../face-recognition/grouping.py) uses only references from the same collection and detected category. A newly detected individual can retain an internal one-photo group and match later uploads. The regular gallery, suggestions and group picker hide automatic singletons. Deliberately named or manually confirmed identities stay visible. Album filtering does not hide an established group just because only one of its photos is in that album.
- `FACE_SUGGESTIONS_ENABLED` controls whether named groups can supply matching examples. It defaults to true. Manual selection remains available. No model trains on family photos.

### Human grouping v4

- [Face detection](../face-recognition/recognition.py) runs YuNet at 0.90. Only if the first pass yields no usable faces does the worker retry at 0.75. It keeps exactly one unambiguous retry face. These thresholds are detector scores.
- [Batch matching](../face-recognition/human_matches.py) uses normalized SFace vectors and average linkage at cosine similarity 0.55. It checks remaining links from strongest down to 0.55. A merge needs a mean of at least 0.35 across all cross-group pairs. Two groups with multiple photos each also need two pairs at or above 0.50. At every stage the sets of photo IDs must be disjoint. Two people in one photo cannot automatically join the same group, even through an intermediate match.
- Matching runs in windows of at most 3,840 primary faces. Earlier windows and protected groups provide references. A match to a fixed reference requires 0.55 and a 0.10 lead. Competing detections in one image also need a clear winner. Window boundaries can affect grouping.
- [Retry faces](../face-recognition/group_plan.py) may join primary examples but never connect groups. They need facial similarity of at least 0.20, a score of 0.475 and a lead of 0.05. When both examples have appearance vectors the score is 70% face and 30% appearance. Otherwise it uses facial similarity alone. Appearance alone can suggest a human match for review.
- The worker revisits existing automatic groups with retained evidence on upgrade and when new detections arrive. It preserves manual decisions, recorded rejections and named identities. It publishes a category only if the collection generation and revision are unchanged. Another pass can resume interrupted work. Previously completed scans are not reread for the lower detector threshold. Earlier workers could change the revision on vector expiry without preserving the automatic marker. Where those legacy rows cannot be distinguished from manual edits, the group stays visible.

### Animal grouping in v5

- [Duplicate suppression](../face-recognition/duplicates.py) keeps the larger box when same-species detections in one photo overlap heavily or one is largely contained in the other, and appearance similarity reaches 0.85. Every pair in an overlapping set must qualify. The upgrade can remove redundant automatic singleton tags or unassigned detections. It preserves reviewed tags and multi-photo groups. No photo is deleted.
- Direct assignment to an existing group requires **0.90** cosine similarity. Named pets also require a lead of 0.10. A close tie between established pets stays separate. Unresolved new groups can enter the same comparison pass as existing groups.
- Two eligible one-photo dog groups can also join at **0.82** to below 0.90 when each is the other's best match and both lead their next closest eligible example by at least 0.04. At least one must be pending comparison. The worker checks these pairs once per window before combining groups. This exception cannot extend a multi-photo group or change a manual decision. Cats and other species retain the 0.90 threshold.
- [Regrouping](../face-recognition/animal_groups.py) uses stored appearance vectors for unnamed animals of the same species in one collection. It needs no new uploads or preview reads. The [matcher](../face-recognition/animal_matches.py) ranks the strongest links first, checks every cross-group pair against 0.90, then ranks the survivors again until no more merges qualify. Combined groups are limited to 64 detections. This guards against a chain of intermediate matches joining dissimilar animals.
- Within each comparison window, stable ID ordering makes the ranking independent of row order. Windows cover up to 8,192 groups with a vector budget of 24,576 and carry forward up to 4,096 groups. Window boundaries, later uploads and incomplete evidence can still affect results.
- The worker saves the best remaining eligible matches scoring **at least 0.80 and below 0.90** for review, collapsing reciprocal pairs. Scores describe similarity, not the probability of a shared identity. The API reads stored suggestions. Opening the gallery does not run the matcher.
- Regrouping skips people, named groups, recorded manual moves and rejections, groups with missing or expired evidence and photos with multiple detections of the same species. The API marks manual moves and merges so the worker can distinguish them from automatic assignments. An older manual move made before the worker assigned a detection for the first time can be indistinguishable from an automatic assignment.

## Deployment

**Enabling or withdrawing manual runs** changes the application's admission policies. Set `components.face-recognition.cronJob.allowManualRun` to `true` to enable or `false` to withdraw. For either change, [register with routes closed](https://github.com/hehmde-lab/home-platform/blob/main/docs/application-chart.md), verify the installed guards and gateway access controls, then activate the same release inputs. If routes are active, schedule downtime and pass `--allow-route-downtime` to registration.

Use the [Gugum release procedure](../README.md#gugum-release-inputs) and a Home Platform application chart supporting `cronJob.allowManualRun`. Verify the selected chart renders `gugum-face-recognition` as a CronJob with no Deployment or Service. Older charts can reject the new field or ignore the schedule and restart the worker continuously. Keep the three image digests together. Start from a verified database and media backup. Stop the previous worker before upgrading. The backend applies the Flyway migrations. Never run migrations in the worker.

Wait for [Flyway V31](../backend/src/main/resources/db/migration/V31__pending_detection_reviews.sql) and every backend replica before starting the v5 worker. The first scheduled run or **Run now** starts the historical animal pass automatically. V4 human groups keep their existing version. No separate command, re-upload or collection selection is required.

The Python worker owns [`GROUPING_ALGORITHM_VERSION`](../face-recognition/grouping.py). The collection version gates scanning while an animal upgrade is unfinished. Animal batches checkpoint each surviving group. A human category commits its group versions, assignments and review candidates together. A new upload can resolve a previously hidden singleton. Grouping skips idle categories. Allow the first pass to finish before reviewing the updated results.

For upgrades from before V18, existing identities become named. The worker supplements older face-only scans once with animals and people detected without a face. It preserves previous face tags and dismissals. The next pass groups existing unassigned observations, including singletons without compatible vectors. Old selections, exclusions and disabled collections no longer limit processing. The first pass may have a substantial backlog. Tell family members about automatic processing and shared review before rollout.

The worker receives the same restricted Gugum database and media credentials as the API. The media credential is application-scoped and permits writes, although the worker only reads previews. It receives no gateway, bootstrap or platform administrator settings. Review the workload image and network policies accordingly.

The worker reads only vectors with model IDs ending in `+f32le`. Older encrypted vectors cannot provide comparison examples. Retain any older key separately for recovery of backups that need it.

After deployment, verify the schedule and Job outcome without printing credentials or private data.

```bash
kubectl -n gugum get cronjob gugum-face-recognition
kubectl -n gugum get jobs --sort-by=.metadata.creationTimestamp
```

Check that the Job finishes and new groups appear. A failed Job may have committed part of the batch. Fix the cause and let the next run resume. On rollback, stop processing before rolling back application components. Retain the migrations. Older APIs and workers do not distinguish placeholders from confirmed names. Older clients can expose hidden singletons. Restore a matching backup if reverting to the older workflow. Before reopening an isolated backup restore, reconcile erasures since the backup. Live deletion does not recall downloaded files or remove old backup copies.

## API

Paths are relative to [Gugum's API prefix](../README.md#api-overview). `C` means `/collections/{collectionId}`. See [the controller](../backend/src/main/java/com/gugum/familyservice/memory/FaceController.java) for request shapes.

| Operation | Scope |
| --- | --- |
| `GET C/people?albumId=…`, `GET C/face-tags?assetId=…` | Browse groups and stored animal suggestions or inspect detections on a photo. |
| `PUT C/people/{personId}/suggestion` | Send the collection `revision`, the suggested `targetId` and a Boolean `accept`. Refresh after a stale revision (409) or missing pair (404). |
| `GET C/memories/previews?personId=…` | Use a group ID, `category:person`, `category:animal` or `category:both`. Cursors are scoped to the collection, filter, revision and album. |
| `GET C/face-reviews?page=…&personId=…` | Review photos belonging to an individual. Use `?pending=true&page=…` without a group or album for collection-wide review and ranked candidates. |
| `GET C/faces/{faceId}/pair?page=…` | Browse other pending animals of the same species on different photos in the collection. Stored suggestions appear first, in descending score order. |
| `PUT C/faces/{faceId}/pair` | Send `revision`, `otherFaceId`, `otherRevision` and the collection's `groupRevision` to confirm an unnamed group. Refresh on conflict. |
| `PUT C/people/{personId}` | Send the collection revision and either a name or a target group ID. |
| `PUT C/faces/{faceId}/decision` | Send the detection revision to name or dismiss one observation. For a move also include the collection revision as `groupRevision`. Refresh on conflict. |

## Verification

Install the worker dependencies in the test environment. From the repository root run the following with Docker and a disposable PostgreSQL 16 database. The integration tests create an isolated schema, apply the migrations and drop that schema on completion. Use a test-only connection in `TEST_FACE_DSN` reachable from the test container. Never use a production database. The container image includes all five models.

```bash
docker build -t gugum-face-test face-recognition
docker run --rm --cpus=2 --memory=1g --entrypoint python \
  -e TEST_FACE_DSN -e TEST_MIGRATIONS=/migration -e PYTHONPATH=/worker:/packages \
  -v "$PWD/backend/src/main/resources/db/migration:/migration:ro" \
  -v "$PWD/face-recognition/tests:/tests:ro" \
  gugum-face-test -m unittest discover -s /tests
```

Without `TEST_FACE_DSN` the database tests skip. The host-only suite also skips model loading when the files are absent. Test an authenticated image upload, signed download, automatic grouping, viewer edits, denied access across collections, filtering, trash and restore in an isolated stack.

Synthetic tests check the integration. To measure accuracy, evaluate a consented holdout set on the target CPU, keeping examples from the same occasion together. Include different ages, lighting, clothing changes, groups, similar pets and individuals absent from the references. Record missed detections, incorrect categories, precision and abstentions separately for faces, people without faces and animals. Measure peak memory, time per photo, queue recovery and browsing under the 2 CPU and 1 GiB worker limits. ARM64 build success alone cannot establish Raspberry Pi throughput.

### Pet identity models to evaluate

V5 keeps DINOv2 Small and its existing vectors. The first candidate for a separate benchmark is [Open Noodle pet-recognition-small](https://huggingface.co/open-noodle/pet-recognition-small). It offers ONNX inference on whole-animal crops with a pet-specific 512-dimensional projection. This fits the current detector and runtime. A second candidate, [AvitoTech DINOv2-Small for animal identification](https://huggingface.co/AvitoTech/DINO-v2-small-for-animal-identification), fine-tunes the encoder for dogs and cats and would need a validated ONNX export.

Compare false merges, missed matches and review volume on the same labeled photos, including similar-looking pets from different households and the same pet on different occasions. Check redistribution terms and ARM64 resource use before adoption. Either change needs a distinct model ID, fresh embeddings and recalibrated thresholds, even when the vector length matches.
