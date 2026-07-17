# Backlog

## Security

- Replace the backend's MinIO root credentials with a dedicated, bucket-scoped service account. Grant it only the operations required for Gugum media objects in `gugum-media`, store its access key and secret in a separate Kubernetes Secret, and update the backend deployment to use that Secret.
- Move the MySQL credentials out of the committed manifest into a separately created Kubernetes Secret. Use strong, unique passwords and restrict Secret read access to the workloads and administrators that require it.
- Encrypt the host-side persistent storage at rest: use BitLocker for Windows local development and LUKS2 for the Raspberry Pi data volume holding `/var/lib/gugum/mysql` and `/var/lib/gugum/minio`. Document boot-time volume unlocking and an offline recovery-key procedure.
- Restrict host access to the MySQL and MinIO storage directories: use dedicated non-admin accounts, do not expose the directories through SMB/NFS, and apply owner-only filesystem permissions on the Raspberry Pi. Document that host root/Docker/Kubernetes administrators remain trusted and can read mounted data.
- Add encrypted, tested backups for both MySQL and MinIO. Keep at least one backup separate from the host, retain an offline recovery key, and document byte-preserving restore verification for Ukrainian text.
- Evaluate application-level encryption at rest for the higher-threat deployment profile: MinIO server-side encryption backed by a separately hosted KMS and MySQL InnoDB encryption with durable key management. Do not enable either without a tested key backup, recovery, rotation, and restore process.

## Media reliability

- Add retry, cancel, and scheduled reconciliation for stale `PENDING_UPLOAD` assets. Reconcile database records with MinIO, complete successfully uploaded objects where safe, and remove expired orphaned metadata and objects.
- Let a user retry a failed media download without leaving the memory view, with a clear error message when the signed URL has expired or the request fails.
- 0.0 MB = show kbs

## US

- Creation time metadata
- Last memories by album
- Show current album number of memories
- Slide between full-view memories on mobile

## Bugs

- Any 401 results in log out
- Incorrect login incorrect message
- Make memory move question more clear
- Remove slider when there are less then 1 block of items
- Reload memories button reloads the whole page

## Optimisation

The current implementation loads every active memory and every asset for a collection, creates both view and
download URLs for every ready asset, and then derives album counts, covers, filters, and pages in the browser.
The original optimisation bullets therefore need to be implemented as separate API, media-processing, data-access,
and frontend-loading changes rather than as a frontend-only album-grid change.

Recommended implementation order:

1. `US-OPT-01` and `US-OPT-02` to bound the amount of metadata loaded for the first screen.
2. `US-OPT-03` and `US-OPT-04` to stop using original images and videos as browse previews.
3. `US-OPT-05` alongside the new endpoints so server-side chunking does not preserve the current per-memory query
   pattern.
4. `US-OPT-06` and `US-OPT-07` to reduce repeated work and prevent performance regressions.

### US-OPT-01: Load album summaries one page at a time

As a family member, I can see the first album page without loading every memory in the collection, so collections
with many years of content still open quickly.

Acceptance criteria:

- The backend exposes a paginated album-summary contract containing album metadata, the unique active-memory count,
  and no more than the five lightweight preview descriptors needed by the album card.
- The count excludes deleted memories and counts a memory once within an album even when that memory also belongs to
  other albums.
- Album ordering remains deterministic: descending active-memory count, then Ukrainian name, then album ID as a
  stable tie-breaker.
- Desktop and mobile initially request only the four albums visible in the current viewport. The client may prefetch
  at most the next album page after the visible page has rendered.
- Moving, restoring, or deleting a memory refreshes only the affected album summaries and any ordering that changed;
  it does not require downloading the full collection.
- The system no-album entry keeps external ID `0` and follows the same counting, cover, authorization, and paging
  rules as named albums.
- The endpoint requires collection `VIEW` access and never exposes preview metadata from an inaccessible collection.

### US-OPT-02: Load the Latest and All memories feeds in server-side chunks

As a family member, I can start browsing a large collection after a small first response, so the service does not
make me wait for every memory and asset before showing useful content.

Acceptance criteria:

- The backend provides a lightweight Latest feed limited to five memories and a cursor-based All memories preview
  feed. The client requests enough preview descriptors for approximately three current grid viewports, with a
  default chunk size of 36 items and a backend-enforced configurable maximum of 60. Cursors and chunks are API
  implementation details and are not presented as pages in the UI.
- An All memories preview item represents one ready asset card; a text-only memory represents one card. A memory with
  several assets can therefore produce several cards, matching the current grid behaviour.
- Album and image/video filtering happens in the backend. The unfiltered collection feed deduplicates memories across
  album memberships while still returning every matching asset card once.
- Preview ordering is deterministic and the opaque cursor contains enough ordering state to avoid duplicates or
  omissions when several memories share the same creation timestamp.
- A chunk response reports `items`, `nextCursor`, `hasMore`, and `totalItems` so the existing slider can represent
  progress without loading all records.
- **All memories** remains one continuous grid and slider. It does not show page numbers, page labels, next/previous
  page buttons, or a page-change transition.
- The browser initially requests one preview chunk. It starts requesting the next chunk when the user is within one
  viewport of the end of loaded items, so normal slider movement usually reaches already buffered cards.
- If the user reaches an unloaded range before its request completes, the grid displays integrated loading
  placeholders at that position without blocking interaction with already loaded cards.
- Newly loaded cards are appended to the continuous grid instead of replacing its current contents. Their appearance
  uses a short opacity-and-position animation while preserving the slider position and preventing a visible jump.
- The loading animation follows the user's reduced-motion preference, replacing movement with a simple opacity
  transition when reduced motion is enabled.
- Only one request for a cursor may be active at a time. A failed chunk request keeps the currently loaded cards and
  shows a compact Ukrainian retry action at the unloaded end of the slider.
- The browser may prefetch at most one next chunk. Loading 36 preview descriptors must not eagerly download all 36
  preview images: only media in or near the visible viewport is requested.
- The browser does not retain an unbounded number of distant chunks in memory. Removing distant chunks must preserve
  the visible cards and slider position.
- Viewer navigation continues across a chunk boundary by fetching the neighbouring chunk before the user reaches it.
- Bulk selection remains based on memory IDs and survives chunk loading and eviction. Bulk authorization continues
  to happen on the backend for every selected ID.
- Create, edit, album-membership, delete, restore, and permanent-delete operations invalidate only affected feeds,
  totals, and album summaries.

### US-OPT-03: Generate private image previews and video posters

As a family member, I can browse compact image previews and still video posters, so Gugum transfers much less data
than it would by loading original family media into every card.

Acceptance criteria:

- Completing an original upload schedules bounded background preview processing; upload completion is not blocked by
  image resizing or video frame extraction.
- Images receive server-generated small and medium preview variants, with default maximum dimensions of 480 and
  1280 pixels, no upscaling, corrected EXIF orientation, and a browser-efficient format such as WebP.
- Videos receive a still poster image from an early valid frame. Album cards, memory grids, Latest, adjacent-memory
  previews, and deleted-memory previews never load the original video merely to display a thumbnail.
- Original objects remain byte-for-byte unchanged and private. Preview objects use server-generated keys in MinIO;
  media bytes are never stored in MySQL.
- Preview status and object metadata are persisted so processing can be retried safely. A failed preview shows a
  neutral placeholder and does not make the original memory unavailable in the focused viewer.
- A resumable, rate-limited backfill creates previews for existing ready assets without monopolizing Raspberry Pi CPU,
  memory, or temporary disk. Worker concurrency defaults to one and is configurable.
- Permanent deletion and reconciliation delete or repair an asset's previews together with its original object.
- Preview generation validates MIME type, resource limits, and process timeouts before accepting generated output.

### US-OPT-04: Load signed original-media URLs only when needed

As a family member, I download or stream original media only when I open or save it, so background browsing does not
create unnecessary signed URLs or large transfers.

Acceptance criteria:

- Album-summary and preview-feed responses contain signed preview URLs only; they do not contain original view URLs
  or download URLs for every asset.
- Opening the focused viewer requests current memory details and a fresh signed original view URL for the active
  asset. Selecting another attached asset requests its URL only when needed.
- The download URL is issued only after the user activates the download action, reusing the protected download-URL
  endpoint rather than pre-signing every download during listing.
- Every URL response includes an expiry calculated from the time the URL is issued. An expired preview, view, or
  download URL is refreshed once automatically after backend authorization without logging the user out.
- Browse images use native lazy loading and asynchronous decoding, and media requests are started only for cards in
  or near the viewport.
- Browse cards use video posters and have no original video `src`. Full video metadata and bytes begin loading only
  after the focused viewer is opened.
- The client may prefetch only the previous and next focused-memory details. Obsolete requests are cancelled when the
  user changes collection, album, filter, or viewer item.
- The blurred viewer background uses a generated preview, not a second transfer of the original image or video.

### US-OPT-05: Keep database work bounded per response chunk

As a family member, I get consistent response times as a collection grows, so adding more memories does not multiply
database round trips for the same 36 visible cards.

Acceptance criteria:

- Preview and album-summary services use projections or batch queries and do not run one asset, album-membership, or
  no-album lookup per returned memory.
- Automated integration tests assert a fixed upper bound for SQL statements per endpoint chunk; increasing a chunk
  from one to the maximum configured size must not create an N+1 query pattern.
- Flyway adds and documents the composite indexes required by the final query plans, including active-memory ordering,
  album-to-memory lookup, ready-asset lookup, and deleted-memory ordering.
- Query-plan checks use representative collection sizes and confirm that chunk queries do not scan every memory or
  asset in the collection.
- Response assembly and signed-preview generation use memory proportional to the requested chunk, not to total
  collection size.
- JSON response compression is enabled above a configured threshold, while already compressed media continues to be
  served directly by MinIO.
- Existing collection authorization remains at the service boundary before any chunk data or signed preview URL is
  returned.

### US-OPT-06: Revalidate visible data instead of reloading the collection

As a family member, I can refresh or modify a memory without losing my place, so routine actions do not repeat the
entire collection load.

Acceptance criteria:

- The client caches album summaries, Latest, and preview chunks by authenticated user, collection, album, media filter,
  and cursor.
- Manual refresh revalidates the visible album page and memory chunks through the API; it does not reload the browser
  page or reset the selected album, filter, viewer position, or valid bulk selection.
- Successful create, edit, membership, delete, restore, and permanent-delete actions update the visible cached item
  immediately and revalidate only affected counts and chunks in the background.
- Switching collection, filter, or account cancels obsolete requests, and a late response cannot overwrite state for
  the newly selected context.
- Cached private metadata is cleared on logout, `403`, or access-list changes and is not persisted by Gugum in
  `localStorage` or another long-lived browser store.
- A background revalidation failure keeps already visible authorized data on screen, marks it as stale, and shows a
  focused Ukrainian retry message without clearing the whole workspace.

### US-OPT-07: Measure performance on self-hosted hardware

As the service owner, I can detect a memory-loading regression before deployment, so optimisations remain effective
on the Raspberry Pi target rather than only on a developer PC.

Acceptance criteria:

- A repeatable benchmark fixture contains at least 10,000 active memories, 20,000 ready assets, 200 albums,
  multi-album memberships, and deleted records.
- The documented benchmark measures first album-summary page, first Latest response, first All memories preview chunk,
  next preview chunk, focused-memory details, SQL statement count, response bytes, and time to first visible preview.
- On the documented Raspberry Pi 5 profile over the local network, the p95 backend time for each first-page metadata
  endpoint is below one second and the first visible preview appears within 2.5 seconds after collection selection.
- CI runs a smaller deterministic performance smoke test and fails when endpoint query counts become unbounded or
  median execution time regresses by more than 25 percent from the stored baseline without an approved baseline
  update.
- Operational metrics expose endpoint latency, database time, signed-URL creation time, preview queue depth,
  processing failures, and bytes returned. Metrics and logs do not expose bearer tokens, signed query strings,
  original filenames, or MinIO object keys.
- The architecture document records the measured environment, dataset, results, and any intentionally accepted
  deviation when these stories are implemented.
