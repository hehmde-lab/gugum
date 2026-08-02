# Backlog

## Progressive web app

### US-PWA-01: Install Gugum from a phone browser

As a family member, I can install Gugum from my phone browser to my home screen, so I can open it like a private app without an App Store release.

Acceptance criteria:

- Gugum provides a web app manifest with Ukrainian name and short name, purpose-built icon assets, theme colours, the `/gugum` start URL, and standalone display mode.
- Supported browsers present their normal install or **Add to Home Screen** option; the installed app opens without the usual browser address bar where the platform supports it.
- The manifest, icons, and service worker work correctly when Gugum is hosted beneath the `/gugum` path rather than at the domain root.
- A service worker caches only the static application shell and versioned frontend assets. Authenticated API responses, bearer tokens, signed media URLs, and family-media bytes are never stored in shared offline caches.
- Opening the installed app without a network connection shows a clear Ukrainian offline state and does not display stale private memory data as current.
- Logout clears any user-specific in-memory state as it does in the browser; installing the app does not weaken the existing authentication or signed-media authorization rules.

## Security

- Add an integration test that proves the Kubernetes `gugum_app` account cannot access another application's database
  and the Gugum MinIO account cannot list or read another application's bucket.
- Add application-aware backup/restore verification that checks Flyway state, Ukrainian text, asset/object parity,
  previews, signed URLs, and deleted-memory retention against backups produced by `home-platform`.

## Media reliability

- Add retry, cancel, and scheduled reconciliation for stale `PENDING_UPLOAD` assets. Reconcile database records with MinIO, complete successfully uploaded objects where safe, and remove expired orphaned metadata and objects.
- Let a user retry a failed media download without leaving the memory view, with a clear error message when the signed URL has expired or the request fails.
- 0.0 MB = show kbs

## US

### US-AUTH-01: Change a temporary password

As a family member, I can replace the temporary password issued by the owner with my own password, so only I know the long-term credential for my Gugum account.

Acceptance criteria:

- An owner-created account is marked as requiring a password change; the generated temporary password is shown to the owner once only and is never stored, logged, or returned by later API calls.
- A user signing in with a password that requires changing is taken directly to a focused Ukrainian password-change screen before they can access the hub, memories, or other protected APIs.
- The user provides the temporary password and a new password twice; the new password follows the current password policy and cannot be saved when confirmation differs.
- On successful change, the backend replaces only the BCrypt password hash, clears the password-change requirement, and invalidates any active sessions for that account.
- An owner can issue a fresh temporary password for an existing member; that immediately invalidates the previous password and requires a change at the next login.
- All password-change and reset operations are authorized and rate-limited. Password values never appear in responses, browser storage, logs, error messages, or audit records.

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
- Page reloads on preview load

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
  memory, or temporary disk. Worker concurrency defaults to two, is configurable, and is capped at four.
- Permanent deletion and reconciliation delete or repair an asset's previews together with its original object.
- Preview generation validates MIME type, resource limits, and process timeouts before accepting generated output.

### US-OPT-04: Load signed original-media URLs only when needed

Implemented 2026-07-18. Browse and album responses expose only signed previews; focused-memory retrieval signs only its requested asset, while download URLs remain action-triggered and URL payloads carry issued-at expiry metadata.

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

Implemented 2026-07-19. The frontend keeps a per-session, in-memory cache for album-summary pages, Latest, and preview chunks; refreshes and mutations revalidate only visible data, cancel obsolete requests, and retain authorized content with a Ukrainian stale-data retry notice if revalidation fails.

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
