# Gugum: current architecture and product handoff

This document describes the implemented system as of the current repository state. Read it before making a cross-cutting change; use [user stories](user-stories.md) for accepted behaviour and [the backlog](backlog.md) for deliberately unfinished work.

## Product scope and non-negotiable rules

Gugum is a self-hosted family-memory service. The current release is for one family, while keeping family ownership explicit enough for future multi-family work.

- A memory is metadata in MySQL, never a database blob. Images and videos are private objects in MinIO.
- The system has application roles `OWNER` and `MEMBER`, plus collection permissions `VIEW` and `CONTRIBUTE`.
- The global **Family memories** collection is visible and contributable by every authenticated user. A private collection belongs to its creator.
- All browser-facing UI text is Ukrainian. Engineering documentation and code may remain English.
- Browsing must stay visually calm: creation and access management use modal dialogs, not persistent forms.
- The backend is the authorization boundary. A signed MinIO URL may only be issued after a backend permission check.
- Do not expose permanent MinIO credentials, make the bucket public, or alter MinIO's on-disk files with FTP, SMB, NFS, or a separate process.

## System map

```text
React + Vite browser UI
  |  /api requests (Vite proxy in development)
  v
Spring Boot API ────────────────> MySQL
  |
  | authorizes, then creates 15-minute signed S3 URLs
  v
MinIO S3 API <──── direct browser PUT / GET ──── browser
  |
  v
node-local persistent disk
  (PC directory for Kind, USB SSD/HDD on Raspberry Pi)
```

The Gugum Helm chart deploys the backend and frontend in the `gugum` namespace. The frontend is
a static Nginx container; it serves the SPA under `/gugum` and proxies its same-origin `/api` requests to the
cluster-internal backend Service. Shared MySQL, MinIO, persistent storage, Kind, Raspberry Pi configuration, TLS,
and ingress routing are owned by the separate `home-platform` workspace and deployed through its
`helm/home-platform` Helm chart. Platform administrator Secret values are supplied outside Helm.

## Repository map

| Path | Responsibility |
| --- | --- |
| `frontend/` | React 18, TypeScript, Vite single-page UI and its Nginx production container. `src/App.tsx` holds the current screen and dialog state; `src/api.ts` is the API client. |
| `backend/` | Java 21 / Spring Boot 3.4 API, security, domain services, Flyway migrations, and tests. |
| `backend/src/main/resources/db/migration/` | Ordered MySQL/H2 schema migrations. Never modify an applied migration; add a new one. |
| `helm/gugum/` | Helm chart for Gugum backend/frontend workloads only. It consumes the platform contract ConfigMap and restricted credential Secret created by `home-platform`. |
| `k8s/README.md` | Deployment order and the contract for consuming `home-platform`. |
| `docs/platform-integration.md` | Gugum's database, bucket, credential, endpoint, and deployment-order contract with `home-platform`. |
| `docs/user-stories.md` | Accepted product behaviour and UI requirements. |
| `docs/backlog.md` | Deferred work; do not silently treat these as completed requirements. |

## Domain model and authorization

### Users and tokens

- `app_users` stores email, BCrypt password hash, `OWNER`/`MEMBER`, and enabled state.
- `GUGUM_BOOTSTRAP_OWNER_EMAIL` and `GUGUM_BOOTSTRAP_OWNER_PASSWORD` create the first owner if missing. The password must have at least 12 characters.
- `POST /api/auth/login` returns a signed bearer token. The JWT contains the user's email subject and expires after `GUGUM_JWT_TTL_SECONDS`, defaulting to **3,600 seconds (one hour)**. There is no refresh-token flow.
- In Kubernetes, `GUGUM_JWT_SECRET` is mandatory and must contain at least 32 characters. The non-Kubernetes development profile generates an ephemeral secret only when none is configured.
- Only an `OWNER` can call `POST /api/users` to create a member. The request contains an email; the backend generates a 24-character temporary password with `SecureRandom`, stores only its BCrypt hash, and returns the plaintext once in that creation response. `GET /api/users` is authenticated and powers the access-dialog email suggestions.

### Collections and grants

`memory_collections` is the top-level content boundary. A collection has an owner email, name, optional description, global flag, and creation time.

- Global collection: all authenticated users can view and contribute. Only application `OWNER`s can manage its grants.
- Private collection: its creator can view, contribute, and manage grants. Other users need a matching direct-email or role grant.
- `VIEW` permits reading collection metadata, memories, albums, and signed media URLs.
- `CONTRIBUTE` includes viewing and permits creating and deleting memories, initiating/completing uploads, and creating albums.
- `collection_access_grants` stores either one email or one role. The service rejects duplicate grants and a user grant already covered by a stronger effective role/owner/global permission.
- Only the collection manager can revoke an explicit grant. The implicit private owner and global-family access are not removable grants.

### Albums, memories, and media assets

```text
collection 1 ── * album
collection 1 ── * memory
memory     * ── * album (through `memory_albums`)
memory     1 ── * memory_asset
```

- `albums` holds collection, name, optional description, creator, time, and a system-album marker. Every collection has one persisted **Спогади без альбому** system album; it is exposed by the API as the stable special album ID `0` (`NO_ALBUM_ID`) while its real database ID preserves the memory foreign key. An album always inherits its collection permissions.
- `memories` holds collection, title, optional description, creator email/role, and time. `memory_albums` holds memberships, so one memory can appear in several named albums without duplicating its assets or MinIO objects. A memory with no named membership is assigned only to the system no-album relation.
- `memory_assets` holds the object key, original filename, declared and uploaded media details, status, and time. Its server-generated key is `families/single/memories/{memoryId}/{assetId}`.
- Asset status is either `PENDING_UPLOAD` or `READY`.

Flyway migrations currently progress from `V1` through `V12`: initial memories; users/audit fields; assets; collections/grants; albums and `memories.album_id`; required album assignment with a legacy album for existing memories; optional memory descriptions; the persisted system no-album marker/backfill; `memory_albums` for multiple album memberships; deleted-memory audit and retention fields; persisted small/medium preview keys plus their processing state; and composite indexes for bounded active/deleted feeds, album memberships, and ready-asset lookup.

## Media upload, viewing, and deletion lifecycle

Only `image/*` and `video/*` MIME types are accepted. The maximum configured declared size is `GUGUM_MEDIA_MAX_UPLOAD_BYTES`, default **5 GiB**.

1. The UI creates a memory through the backend.
2. It calls the asset-initiation endpoint with filename, MIME type, and size. The backend creates a `PENDING_UPLOAD` record and returns a 15-minute signed `PUT` URL.
3. The browser uploads directly to the MinIO host. It never receives MinIO credentials.
4. The UI calls the completion endpoint. The backend `stat`s the object, verifies the expected byte count, and marks the asset `READY`.
5. Completion enqueues a bounded background preview job and returns immediately. By default, two FFmpeg jobs run concurrently (configurable from one to four) to create private 480px and 1280px WebP variants or video posters, which are stored under server-generated keys with their processing state. Existing ready assets are retried/backfilled in equally bounded batches on a configurable interval.
6. Album cards, feeds, adjacent-memory decoration, and deleted-memory cards use the signed small preview URL when it is ready. A missing or failed preview renders a neutral placeholder; it does not prevent opening the original media.
7. `GET /api/collections/{id}/memories/{memoryId}` returns focused-memory details with a signed original URL and, when ready, the selected asset's signed small preview URL or video poster. The browser displays an image preview while its original loads, then replaces it; browse endpoints contain no original-media URL.

For a multi-file addition, the browser runs each file's create, signed-upload, and completion lifecycle independently, with at most three files in flight at once. This shortens batch uploads without allowing an unbounded number of concurrent MinIO transfers; a failure stops scheduling any further files while already-started transfers finish normally.

`PENDING_UPLOAD` is not automatically synchronized with MinIO. A failed upload, closed browser, or failed completion can therefore leave stale metadata or an orphan object; reconciliation is intentionally tracked in the backlog.

Deleting an active memory requires `CONTRIBUTE` and is recoverable: the backend records the deletion actor and time, sets a seven-day purge deadline, and excludes the memory from active collection queries without deleting metadata, album memberships, or MinIO objects. Contributors can list the collection's deleted memories, restore one or many with their existing memberships, or permanently delete them. Permanent deletion removes every known MinIO object before deleting asset metadata, album relations, and the memory record; a storage failure leaves metadata available for retry. An hourly scheduled cleanup applies the same permanent-deletion path after the retention deadline.

The S3 client uses `us-east-1` as an S3 request-signing region. This is a protocol compatibility value, not a physical cloud region or a statement about where the home server is located.

## Current frontend behaviour

- The authenticated session is stored in browser `localStorage`. Gugum clears it and returns the user to login only when its backend explicitly marks the submitted bearer token as invalid or expired. A generic `401` from a proxy, an outdated backend, or another unrelated request leaves the current session intact and shows the Ukrainian request error.
- The owner-only administration space is available by direct navigation to `/gugum/admin`; it intentionally has no entry in the normal hub or memory UI. Its backend actions remain protected by the `OWNER` role. It currently creates member accounts and reveals each generated temporary password once, without putting it in browser storage.
- The active workspace location (hub or memories, collection, album, feed view, filter, and album page) is stored only in browser `sessionStorage` for the authenticated email. Reloading the current tab restores that location without persisting memory data; logout, a `401`, or account change clears it. Album pages, Latest results, and preview chunks are cached only in Workspace memory, keyed by authenticated user, collection, album, filter, and cursor; this private cache is never written to browser storage and is cleared on logout, `403`, access changes, and Workspace unmount.
- Refresh revalidates the visible album page and loaded preview chunks without resetting navigation, the viewer, grid position, or valid bulk selection. Revalidation retains an unchanged asset's still-valid signed preview URL, avoiding a second thumbnail transfer solely because a new signed URL was issued. API reads bypass the browser HTTP cache while the Workspace retains its own per-session in-memory cache, so a guarded four-second polling loop continues until every visible preview reaches a terminal state without requiring a page reload. Collection/filter changes abort obsolete requests, and late responses are ignored. A failed background refresh retains the authorized visible data and presents a compact Ukrainian stale-data notice with the existing refresh action.
- The compact count in the memories header reflects the active tab: the displayed Latest entries or the current filtered All memories result, not the collection-wide total while viewing Latest.
- The collection sidebar shows only accessible collections without overlapping the album area: desktop shows two items and mobile shows four in a 2×2 viewport. A vertical or horizontal slider appears only when additional collection pages are available. The access dialog shows current grants and blocks redundant additions before submission; the backend enforces the same rules.
- The main page has **Latest** (up to five memories) and **All memories** views. **Latest** is a vertical update list with media preview, title, timestamp, creator, and a short description when one is provided. It follows the selected album, returning to collection-wide results when **All albums** is active. The backend serves Latest separately from a cursor-based All memories preview feed; the browser starts with 36 cards, loads a next chunk when the grid is within one viewport of its end, and appends it without changing the slider position. **All memories** has a four-row mobile grid showing up to twelve memory previews at once, limited to media, title, and date. While the grid is actively moving, a thin translucent scroll thumb appears at its edge; its small date label travels with the thumb and identifies the current block. Both disappear when browsing settles and do not reserve grid space. A horizontal finger swipe or mouse drag anywhere in the grid changes the page. Each individual ready asset remains a grid item, while a text-only memory remains one item; album and image/video filtering are performed by the feed endpoint. Until generated posters are implemented, video browse surfaces load only media metadata to show a still frame. Selecting a preview opens a focused media viewer; for videos, its active player is the only video element in the viewer, so the background and adjacent-memory decoration never compete with playback. The image viewer retains its blurred media background. When an image preview is ready, the focused viewer first renders its private 480px preview and fades in the authorized original only after it has loaded, so opening a memory remains useful on a slow connection. After that original is ready, the browser preloads previews for the next two memories and one next image original at low priority; it skips the original preload for Save-Data and 2G-class connections and cancels obsolete preloads. When opened from a selected album, the focused viewer obtains that album's ordered active-memory IDs and shows the focused memory position plus album total in a compact pill, including immersive view. On mobile, a horizontal swipe moves to the neighbouring memory without navigation arrows; its nearby blurred preview is revealed during the gesture. Ready assets show a download action in the grid and focused viewer; it requests a fresh, authorized signed URL only after the action is selected. The viewer contains the description when provided, creator, attached-media selection, and, for contributors, deletion action; desktop left/right controls move through neighbouring memories and expose their blurred previews where available.
- Album cards show a large primary preview and a strip of the next previews. Their four-item viewport is loaded through a paginated album-summary endpoint, which returns only card metadata, active-memory counts, and at most five ready-media preview descriptors per album. Desktop retains its four-card page controls and prefetches the next page; mobile appends pages as chunks to a native horizontal two-by-two slider, prefetching after the first viewport and loading each subsequent chunk near the visible end. Albums are ordered by descending active-memory count, then Ukrainian name, then ID. Contributors can drag an All memories card onto an album card; the focused confirmation dialog chooses whether it adds or moves a membership. The separate **All albums** action is active by default and visibly marks every displayed album; selecting an album opens its filtered **All memories** grid and visibly marks that album instead. **Latest** always shows updates from every album, and **All memories** clears the album filter and deduplicates memories with several memberships. Album names appear in the focused memory viewer, not on individual memory previews.
- Every new memory must belong to an album. The new-memory dialog explicitly lets a contributor select an existing album or create a new one by name; this applies equally to one memory, a multi-file package, and a text-only memory. A new package album receives every created memory, while each file remains an individual memory with the entered memory title. Its original filename appears only in the focused viewer beside the download action.
- Contributors can edit a focused memory's title and optional description inline; changes save when a field loses focus. They can also see deletion actions; viewers cannot. Individual asset deletion, retrying a failed download, and upload retry/cancel are not implemented yet.
- In the **All memories** grid, viewers and contributors can mark one or more memories with the small circle in the card's upper-right corner. When an album is open, a compact control selects every active memory in that album, including memories outside the currently loaded preview chunks. Compact icon controls beside **Manage access** show the selection, let users clear it or download every selected ready asset as one streamed ZIP archive, and let contributors add all selected memories to an album or move them to one through a focused dialog. Bulk album changes reuse the individual drag-and-drop membership rules: adding creates another album relation where allowed, while moving leaves each memory only in the target album. Contributors can also delete all selected memories after one explicit confirmation. The backend authorizes every selected memory before streaming its private MinIO objects; the frontend Nginx proxy passes archive responses through without buffering them, so large albums do not consume its limited pod memory. The existing per-memory authorization and deletion lifecycle applies to every selected deletion.
- Contributors access **Видалені спогади** through a quiet icon in the selected collection header. It opens a focused recovery dialog with previews, deletion actor/time, and the permanent-deletion deadline; supports individual and multi-selection restore; and requires a separate irreversible confirmation for individual or bulk permanent deletion. View-only users cannot see the icon or retrieve deleted records through the API.

The focused viewer also shows the active memory's newest-first position and total for **All memories**; a selected album continues to use that album's own ordered active-memory list.

## HTTP API summary

All endpoints except health and login require `Authorization: Bearer <token>`.

| Method | Endpoint | Required access | Purpose |
| --- | --- | --- | --- |
| `GET` | `/api/health` | Public | Basic application health. |
| `POST` | `/api/auth/login` | Public | Exchange email/password for bearer token. |
| `GET` | `/api/users` | Authenticated | List users for access selection. |
| `POST` | `/api/users` | `OWNER` role | Create a member account and return its generated temporary password once. |
| `GET`, `POST` | `/api/collections` | Authenticated | List accessible collections / create a private collection. |
| `GET` | `/api/collections/{id}` | `VIEW` | Read one collection. |
| `POST` | `/api/collections/{id}/access/users` | Manage | Grant direct user permission. |
| `POST` | `/api/collections/{id}/access/roles` | Manage | Grant role permission. |
| `DELETE` | `/api/collections/{id}/access/{grantId}` | Manage | Revoke an explicit grant. |
| `GET` | `/api/collections/{id}/albums` | `VIEW` | List albums. |
| `GET` | `/api/collections/{id}/albums/summaries?page={page}&size=4` | `VIEW` | Paginated album-card summaries with active-memory counts and at most five ready-media previews per album. |
| `POST` | `/api/collections/{id}/albums` | `CONTRIBUTE` | Create an album while adding a memory or package. |
| `GET`, `POST` | `/api/collections/{id}/memories` | `VIEW` / `CONTRIBUTE` | List deduplicated memories / create metadata. POST requires an `albumId` from the same collection; responses expose `albumIds`. |
| `GET` | `/api/collections/{id}/memories/latest?albumId={id}` | `VIEW` | Latest five lightweight memory previews, optionally limited to one album. |
| `GET` | `/api/collections/{id}/memories/previews?albumId={id}&mediaType={ALL\|IMAGE\|VIDEO}&cursor={opaque}&size={1..60}` | `VIEW` | Cursor-based All memories asset-card feed. Responses include `items`, `nextCursor`, `hasMore`, and `totalItems`; the default chunk size is 36 and the configurable server maximum is 60. |
| `GET` | `/api/collections/{id}/memories/selection?albumId={id}` | `VIEW` | List newest-first active memory IDs in one album, or collection-wide when `albumId` is omitted, for bulk selection and viewer positions; no media metadata or URLs are returned. |
| `GET` | `/api/collections/{id}/memories/{memoryId}?assetId={assetId}` | `VIEW` | Focused memory details. The selected ready asset receives a fresh signed original view URL and its small preview URL when available; other assets retain browse-preview descriptors. |
| `PATCH` | `/api/collections/{id}/memories/{memoryId}` | `CONTRIBUTE` | Update a memory's title and optional description. |
| `POST` | `/api/collections/{id}/memories/{memoryId}/album-memberships` | `CONTRIBUTE` | Add, move, or remove a membership without copying media. |
| `DELETE` | `/api/collections/{id}/memories/{memoryId}` | `CONTRIBUTE` | Move an active memory to deleted memories for seven days. |
| `GET` | `/api/collections/{id}/memories/deleted` | `CONTRIBUTE` | List recoverable deleted memories and their purge deadlines. |
| `POST` | `/api/collections/{id}/memories/deleted/{memoryId}/restore` | `CONTRIBUTE` | Restore a deleted memory with its album memberships. |
| `DELETE` | `/api/collections/{id}/memories/deleted/{memoryId}` | `CONTRIBUTE` | Permanently remove a deleted memory and its media. |
| `POST` | `/api/collections/{id}/memories/{memoryId}/assets` | `CONTRIBUTE` | Create pending asset and signed upload URL. |
| `POST` | `/api/collections/{id}/memories/{memoryId}/assets/{assetId}/complete` | `CONTRIBUTE` | Validate object and mark asset ready. |
| `GET` | `/api/collections/{id}/memories/{memoryId}/assets/{assetId}/download-url` | `VIEW` | Issue a fresh signed download URL. |
| `POST` | `/api/collections/{id}/memories/download-archive` | `VIEW` | Stream all ready assets from selected memories as one ZIP download. |

Browse endpoints contain only signed preview URLs. The focused viewer requests one selected original URL, while the explicit download-URL endpoint is called only after the download action.

## Configuration and local development

The defaults in `application.properties` use an in-memory H2 database. The `k8s` profile (also used by Docker Compose) points to MySQL and enables health probes. Environment values belong in shell variables, a local ignored `.env`, or Kubernetes Secrets; never commit real credentials.

| Variable | Meaning |
| --- | --- |
| `GUGUM_JWT_SECRET` | JWT HMAC secret; at least 32 characters in Kubernetes. |
| `GUGUM_JWT_TTL_SECONDS` | Access-token lifetime; default 3600. |
| `GUGUM_BOOTSTRAP_OWNER_EMAIL`, `GUGUM_BOOTSTRAP_OWNER_PASSWORD` | Initial owner account values. |
| `GUGUM_MEDIA_S3_ENDPOINT` | Backend-reachable MinIO endpoint, for example internal service DNS. |
| `GUGUM_MEDIA_PUBLIC_ENDPOINT` | Shared browser origin used while signing MinIO URLs: `https://hehmde.com` in production. The ingress must preserve this host when forwarding signed media. |
| `GUGUM_MEDIA_PUBLIC_PATH_PREFIX` | Browser-facing media route prepended after signing; `/media` for the shared origin, empty for direct local Compose MinIO. The ingress removes this prefix before MinIO validates the signature. |
| `GUGUM_MEDIA_ACCESS_KEY`, `GUGUM_MEDIA_SECRET_KEY` | Restricted credentials for the private `gugum-media` bucket. Kubernetes reads them from `gugum-platform-secret`; platform root credentials are never supplied to Gugum. |
| `GUGUM_MEDIA_BUCKET` | Private bucket, default `gugum-media`. |
| `GUGUM_MEDIA_URL_EXPIRY_SECONDS` | Lifetime for signed upload, preview, original-view, and download URLs; default 900 seconds. Each URL response reports its issued expiry. |
| `GUGUM_MEDIA_MAX_UPLOAD_BYTES` | Maximum declared media size, default 5 GiB. |
| `GUGUM_DELETED_MEMORY_CLEANUP_INTERVAL_MS` | Interval between expired-memory cleanup runs, default one hour. |
| `GUGUM_MEMORY_PREVIEW_FEED_MAX_SIZE` | Maximum All memories preview descriptors returned by one chunk, default 60. |
| `GUGUM_HTTP_COMPRESSION_MIN_RESPONSE_SIZE` | Minimum JSON response size in bytes before HTTP compression, default 2,048. Media remains served directly by MinIO. |
| `GUGUM_MEDIA_PREVIEW_MAX_SOURCE_BYTES` | Largest original accepted by the bounded preview worker, default 1 GiB. Larger originals remain available without a browse preview. |
| `GUGUM_MEDIA_PREVIEW_TIMEOUT_SECONDS` | FFmpeg timeout for one preview variant, default 60 seconds. |
| `GUGUM_MEDIA_PREVIEW_WORKER_COUNT` | Concurrent FFmpeg preview jobs, clamped from 1 to 4; default 2. The Helm backend defaults reserve 512 MiB and allow 1 GiB for preview processing. |
| `GUGUM_MEDIA_PREVIEW_BACKFILL_INTERVAL_MS` | Delay between retry/backfill jobs, default 15 minutes. |

Useful local commands:

```powershell
# Backend tests
Set-Location backend
.\gradlew.bat test

# Frontend type-check and production build
Set-Location ..\frontend
npm run build

# Frontend development server (proxies /api to hehmde-pi.local:8080/gugum)
npm run dev

# Full local Compose stack after setting the values in .env
Set-Location ..
docker compose up --build
```

The Vite proxy targets `http://hehmde-pi.local:8080/gugum` and preserves the browser's existing `/api` paths through
the platform path route. For Compose development, change the proxy deliberately; MinIO's Compose public endpoint is
`http://localhost:9000` and permits the Vite origin `http://localhost:5173`.
Docker Compose is an isolated application-development stack rather than the shared home platform. Create its private
`gugum-media` bucket through the local MinIO console at `http://localhost:9001` before testing uploads.

## Kubernetes and shared-platform topology

Read [the integration contract](platform-integration.md) and [k8s/README.md](../k8s/README.md) before changing
deployment files. The separate `home-platform` workspace is authoritative for cluster creation, Raspberry Pi storage,
shared-service versions, ingress infrastructure, and backup procedures.

- The `home-platform` chart owns the `gugum` namespace labels, restricted credential Secret, platform contract, onboarding Jobs, and ingress. Gugum owns only its backend and frontend workloads.
- MySQL is reached at `mysql.platform.svc.cluster.local:3306`; Flyway migrates only the provisioned
  `family_service` database through the restricted `gugum_app` account.
- MinIO is reached internally at `http://minio.platform.svc.cluster.local:9000`; the backend receives credentials
  restricted to the private `gugum-media` bucket.
- `gugum-platform-secret` supplies `MYSQL_USERNAME`, `MYSQL_PASSWORD`, `MINIO_ACCESS_KEY`, and `MINIO_SECRET_KEY`.
  Platform administrator credentials never enter the Gugum namespace.
- `home-platform` owns the ingress manifests, TLS Secret references, and Traefik middleware. It exposes one host:
  `http://hehmde-pi.local` on the LAN and `https://hehmde.com` publicly. Gugum is served at `/gugum`, its API at
  `/gugum/api`, and signed media at `/media`. The frontend proxies the API over cluster networking. A browser receives
  signed media URLs such as
  `https://hehmde.com/media/gugum-media/...`. The media route removes `/media` before forwarding to MinIO while
  preserving the request host, method, body, and query string; this is required for the original S3 signature to
  remain valid. No public `media.hehmde.com` route exists.
- Local Kind host ports remain `8080` and `8443` when configured by the platform.
- The Pi LAN contract uses `http://hehmde-pi.local` with `GUGUM_MEDIA_PUBLIC_PATH_PREFIX=/media`, so direct signed
  uploads and downloads stay on the local cluster without a media subdomain. A Kind override may use its mapped port.
- `VERSION` is the shared frontend/backend release tag for Pi deployments. `scripts/deploy-pi.ps1` builds both ARM64
  images, imports them into the Pi's K3s image store, upgrades the Gugum chart, and restarts both workloads so an
  imported image is used even when the tag is unchanged. For Kind, load both versioned images
  with `kind load docker-image`, install the chart with the Kind values override, then wait for both rollouts before
  browser verification.

## Known gaps and change guidance

The following are deliberately incomplete and should be considered before expanding adjacent functionality:

- There is no reconciliation, retry, cancellation, or expiry cleanup for `PENDING_UPLOAD` assets.
- A contributor cannot delete a single asset from a memory; only the whole memory can be deleted.
- The frontend has no retry for an expired/failed signed download URL even though the backend endpoint exists.
- There is no refresh-token/session renewal, automated application-aware restore verification, or multi-family
  partitioning. Album-card summaries are paginated; Latest and All memories feeds are not yet paginated.
- Album movement/deletion is minimal. Albums are created while adding a memory or package; moving existing memories and deleting albums are not implemented.

When implementing a feature, keep the authorization check at the service boundary, add tests for new business/API paths, add a Flyway migration for schema changes, update the relevant user story and this document if the architecture or product contract changes, and add deferred work to `docs/backlog.md`.
