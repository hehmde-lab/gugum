# Gugum

Gugum is a private family photo and video archive with a Ukrainian interface. Family members can browse recent memories, organize albums, share private collections, download selected files as a ZIP and recover deleted memories for seven days.

[Run locally](#run-locally) · [UI design](#ui-design) · [Architecture](#architecture) · [API](#api-overview) · [Deploy](#deploy-to-home-platform) · [Troubleshooting](#troubleshooting) · [User stories](docs/user-stories.md) · [Backlog](docs/backlog.md)

## Run locally

Use Docker Compose v2, Node.js 22.13 or later in the 22.x series and npm. Start in the repository root. This development stack uses local passwords and gives the backend Silo administrator credentials. Keep it on a trusted development machine with disposable data. Compose publishes ports 8080, 9000 and 9001 on host interfaces.

### 1. Configure the services

Copy [.env.example](.env.example) to an ignored `.env`. Replace every placeholder. In an existing file, remove the `GUGUM_` prefix from the JWT secret and both owner variables. Choose a random `JWT_SECRET` of at least 32 characters, an owner email and a password of at least 12 characters. Use separate passwords for the PostgreSQL administrator, application role and Silo.

Use the checked-in [local override](compose.local.yaml) for development. It clears the gateway prefix so signed reads go directly to Silo. Keep credentials in the ignored `.env`.

On Unix, ensure the container's PostgreSQL user can read [postgres-init.sql](postgres-init.sql). The script contains no credentials. On restrictive checkouts run `chmod 644 postgres-init.sql` before the first startup.

```sh
docker compose -f docker-compose.yml -f compose.local.yaml config --quiet
docker compose -f docker-compose.yml -f compose.local.yaml up --build
```

Once the services are up, open [the Silo console](http://localhost:9001), sign in with `SILO_ROOT_USER` and `SILO_ROOT_PASSWORD` and create the private `gugum-media` bucket. Compose does not run the platform provisioner.

### 2. Start the browser application

Create `frontend/.env.local` with these exact settings. Leave the final value empty. Vite forwards `/api` to Spring without adding `/gugum`. The Host header selects the allowed signing origin.

```dotenv
VITE_API_PROXY_TARGET=http://127.0.0.1:8080
VITE_API_PROXY_HOST=localhost:9000
VITE_API_PROXY_PREFIX=
```

In another terminal, from the repository root, run

```sh
cd frontend
npm ci
npm run dev -- --strictPort
```

Open [Gugum](http://localhost:5173). Check [API health](http://localhost:5173/api/health) and [login mode](http://localhost:5173/api/auth/mode). Expect `ok` and `local`. Sign in with the bootstrap owner, add a small photo, open and download it, then delete and restore the memory.

Stop Vite and Compose with Ctrl+C. Use `docker compose -f docker-compose.yml -f compose.local.yaml down` to remove containers while retaining data. PostgreSQL uses a named volume. Silo owns `local-storage/silo`. Access its contents through S3.

## UI design

Gugum should feel like opening a family album together. Make it warm, personal and easy to use across generations. A family member should recognize a moment, see where it belongs and know who can see it.

Apply the [shared UI standards](https://github.com/hehmde-lab/agent-team/blob/main/docs/organization/ui-design.md). The [user stories](docs/user-stories.md) define behavior.

### Let the family supply the character

- **Memories first.** Frame each memory as a print. Preserve natural colors and keep faces clear. Give the family's words room on a yellow paper note in the viewer. Let the reader hide the frame and details for a full-display view.
- **Warmth around the edges.** Use ivory paper, dark plum text and terracotta accents. Keep the background behind the viewer dark and quiet. Give destructive actions a separate color and explicit wording. Check controls against both bright and dark photos.
- **Type that feels personal.** Set album names and memory captions in Lora, with indigo on lavender and chestnut on cream. Use Nunito for dates and controls. Reserve Caveat for the blue handwriting on the yellow note. Check Ukrainian letters such as Ґ, Є, І and Ї and long names at phone size. [Local fonts and licenses](frontend/public/fonts) ship with the app.
- **Family details.** Keep the warm Gugum mark, stitched album covers and paper airplane for moving memories. Use a photo with a curved return arrow for deleted memories. Keep familiar symbols for close, download and navigation.
- **Quiet movement.** Hinge album covers at the spine and keep the caption still. Let a swipe show how the next memory relates to the current one. Keep transitions brief and provide a reduced-motion alternative.

### Speak naturally in Ukrainian

Use the family's words for albums and memories. Keep the tone matter-of-fact when privacy or loss is involved.

| Moment | Suggested copy |
| --- | --- |
| A contributor opens an empty album | «В альбомі ще немає спогадів» with **Додати спогад**. Omit the action for viewers. |
| An upload fails | «Не вдалося завантажити фото. Перевірте з’єднання й спробуйте ще раз.» |
| A contributor deletes a memory | «Спогад потрапить до розділу “Видалені спогади”. Його можна відновити протягом 7 днів. Потім його буде видалено назавжди.» |

Omit a welcome speech or a sentence explaining that tapping a photo opens it. Keep the album destination, sharing permissions and consequences of deletion visible where the choice happens.

### Try it on the collection screen

Let the selected collection name orient the reader. Follow it with recognizable album covers and the memory feed. Give the title and date a consistent place beside or below each preview. Keep creation and access settings in their focused dialogs.

On a phone, check a long album name in the two-column layout and make sure a thumb can select a memory without opening it. On a wider screen, keep the collection list easy to scan while the media holds attention. Try the same screen with one memory, a full album and a view-only account. Use fictional content in shared examples and screenshots.

## Architecture

```mermaid
flowchart LR
  Browser -->|Private HTTPS| Gateway[Shared gateway]
  Gateway <-->|Sign-in and groups| Identity[Authentik]
  Gateway -->|/gugum| UI[Static Nginx frontend]
  Gateway -->|/gugum/api| API[Spring Boot API]
  API -->|Metadata and grants| SQL[(PostgreSQL)]
  API -->|Uploads and previews| S3[Private Silo bucket]
  Faces[Nightly face-recognition CronJob] -->|Queue and recognition vectors| SQL
  Faces -->|Read medium previews| S3
  Gateway -->|/media signed reads| S3
```

| Component | Responsibility |
| --- | --- |
| [Frontend](frontend/) | React 18, TypeScript and Vite. [Nginx](frontend/nginx.conf) serves the production bundle on port 8080 as UID 101. The shared gateway handles API and media traffic. |
| [Backend](backend/) | Java 21, Spring Boot 3.4 and Spring Security. The [runtime image](backend/Dockerfile) runs as UID and GID 10001. FFmpeg writes previews under `/tmp`. Port 8080 serves the API and health probes. |
| [People and animals](docs/face-recognition.md) | The [Python worker](face-recognition/) runs on Home Platform at 03:00 UTC. Atlas can also start a pass manually. The worker groups people and animals across ready photos within each collection. Anyone with view access can name groups and correct matches. Compose runs the API and media services only. |
| [Migrations](backend/src/main/resources/db/) | Flyway runs shared migrations from `migration/` and PostgreSQL-specific migrations from `vendor/postgresql/`. Hibernate validates the schema. Compose uses `family_service` on PostgreSQL 16. The platform chart derives the database name `gugum` from the app name. |
| [Deployment values](platform-values.yaml) | Component images, resources, probes, runtime configuration, storage requests and gateway registration. |

### Accounts and collection access

| Behavior | Local development | Home Platform |
| --- | --- | --- |
| Sign-in | Email and BCrypt password. A signed bearer token lasts one hour by default. | Authentik browser session or an approved Android grant. The gateway supplies UID, groups and optional email and profile name. |
| Membership | The owner creates members at `/admin` in Vite. A temporary password appears once. | Authentik manages users. Every user needs `gugum-users`. Members of `gugum-admins` and the configured bootstrap UID get `OWNER`. |
| Sharing | Direct grants use email. | Direct grants use stable subjects. The picker lists enabled accounts after their first successful visit. There is no live directory lookup. |
| Writes | Bearer token | Browsers send the exact HTTPS Origin and CSRF cookie/header pair from `/api/auth/csrf` using `X-XSRF-TOKEN`. Android sends a [bearer token to the gateway](docs/mobile-api.md) for approved operations. |

Gugum identifies platform accounts by their Authentik UID. On the first visit without email, Gugum assigns a stable, non-deliverable label under `@gugum.invalid`. The label stays with the account if an email is added later. The gateway must still supply a valid UID and `gugum-users` membership.

The gateway supplies the Authentik profile name in `X-authentik-name`. Gugum stores it for display when the account visits. The browser uses the account directory to label existing memories and grants. For local accounts and accounts without a usable name, it shows the part before `@` or a neutral label for a reserved alias. Display names never grant access.

Everyone signed in can view and contribute to **Family memories**. Application owners manage its grants. A private collection belongs to its creator. The creator manages grants to people or roles. `VIEW` allows browsing, downloads and editing recognition groups. `CONTRIBUTE` also permits creating, editing, organizing, deleting and restoring memories.

A collection contains albums and memories. Each new memory needs an album ID. The special ID `0` represents **Спогади без альбому**. A memory can belong to multiple named albums without copying files. Removing its last named membership returns it to the system album. Adding multiple files creates separate memories.

### Media lifecycle

1. After [duplicate review](#exact-duplicate-detection), the browser submits the memory details, album, filename, MIME type, byte count and file modification time when available. The backend accepts images and videos up to 5 GiB by default. It creates a draft and its first `PENDING_UPLOAD` asset in one transaction. Text-only memories use the ordinary creation endpoint.
2. The browser sends an authenticated `PUT` with exactly that `Content-Length`. Chunked transfer encoding is rejected. The backend streams to a new server-generated key and marks the asset `READY`. Three uploads can run per backend instance. HTTP 204 confirms success. If the response is lost, the client checks the asset with `/complete` before resending bytes.
3. After commit, FFmpeg workers generate private 480 px and 1280 px WebP previews or video posters. Browsing uses small previews. Opening a memory requests an original. Missing previews do not prevent access to originals.
4. After checking access, the backend signs reads for the matching configured host. Links last 15 minutes by default. The gateway removes only `/signed-media/gugum` before Silo validates the signature. ZIP downloads stream through the backend.
5. Deleting a memory hides it for seven days and retains its memberships. Contributors can restore it before expiry or permanently remove it. Hourly cleanup purges expired memories. Permanent deletion removes known objects before their metadata.

During upload the backend samples up to 512 KiB from each end of the stream. For JPEG, PNG and WebP it looks for EXIF `DateTimeOriginal`, then `DateTimeDigitized`, with the corresponding offset. It also reads camera make and model from EXIF, creation time and duration from MP4 or MOV headers, and dimensions for JPEG, PNG, GIF and those video formats. Missing or unreadable fields do not block the upload. The database omits GPS coordinates and device serial numbers. The original file retains its embedded metadata.

Browsing, date filters and album selection use the first available time in this order: embedded capture time (`capturedAt`), file modification time (`fileModifiedAt`) and addition time (`createdAt`). The browser sends `File.lastModified` as an optional ISO 8601 instant in `fileModifiedAt` when starting an upload. Earlier uploads lack this value because the original filesystem timestamp was never sent.

The initial file determines the dates of a memory created through the combined upload endpoint. Later attachments retain their own metadata without changing the memory's position. The viewer labels the selected file's best available date **Створено** and shows **Додано** with the memory's addition time and contributor, even when the two dates coincide.

When EXIF includes an offset, the backend uses it to determine the capture instant. When the offset is missing, it treats the camera time as UTC for ordering and marks it with `captureTimeUnzoned`. The browser displays the original clock time and filters by the camera's calendar date. For other timestamps the date follows the viewer's time zone.

The browser uploads up to two files at a time and retries transient failures with a short delay. Before resuming a batch or retrying an HTTP 403, the platform client confirms the same account, contribution rights and a matching CSRF token. It retries a forbidden operation only once.

The platform backend checks the origin, CSRF token, gateway identity and permissions on each write. The client sends the expected account in `X-Gugum-Upload-Subject` for the upload and trash workflows and when loading the collection's date range. If supplied, this header must match the authenticated UID. Older clients can omit it.

Pause or resume a batch in the same dialog. The client reuses acknowledged IDs, skips completed files and lists rejected files separately. Closing the dialog or reloading the page discards this retry state.

The new draft stays hidden until the file is ready. An existing text memory remains visible while an attachment is pending. Hourly cleanup checks pending records older than 24 hours under lock. Only an unfinished draft created by the combined endpoint with its sole matching pending asset qualifies for draft removal. The separate asset endpoint retains its existing metadata cleanup. Legacy pending records are preserved. This cleanup never deletes stored objects. Durable retries and orphan-object reconciliation are [planned](docs/backlog.md).

### Exact duplicate detection

The browser checks file sizes in batches of up to 100 before creating an album or draft. A web worker computes SHA-256 in chunks for files with a candidate size or a repeated size in the selection. A match requires both the byte length and the digest of the entire original. Editing or re-encoding a file can change the result. The [upload story](docs/user-stories.md#us-duplicates-01--review-repeated-files-before-upload) describes how to handle matches.

The backend computes the authoritative digest as it streams each upload to Silo. PostgreSQL stores it on the ready asset. Lookups require contribution rights and only return active matches in the selected collection. The digest index allows intentional copies. Concurrent uploads can both pass the initial check, so Gugum checks again after upload and keeps both files.

For earlier uploads, a background worker reads up to eight eligible originals sequentially per pass through the application's private storage client. The interval defaults to 30 seconds (`app.media.digest.interval-ms`). An interrupted claim expires after one hour. After three failed reads the worker skips that original. The browser warns about incomplete coverage while active originals lack a digest. Restored memories with missing digests or unchecked photos become eligible again.

The worker checks for missing creation dates while computing digests. For a photo already fingerprinted it reads only the first 512 KiB or less. The first ready attachment supplies a missing memory date. Existing dates are preserved. The worker marks undated files as checked so they stay out of later scans. Older photos can change position in the feed as the worker finds their dates.

## API overview

Paths below are relative to `/api` locally or `/gugum/api` through the gateway. Use [the typed client](frontend/src/api.ts) for payloads. In the table, `C` means `/collections/{collectionId}` and `M` means `C/memories/{memoryId}`.

| Paths | Operations |
| --- | --- |
| `/health`, `/auth/mode`, `/auth/me` | GET health, authentication mode or current account |
| `/auth/login`, `/users` | Local POST login and owner-only member creation. GET users lists accounts. |
| `/me/sync` and descendants | [Android photo sync](docs/mobile-api.md#sync) requires a verified mobile grant, including for GET. Gugum enables mobile registration by default. |
| `/collections`, `C/access/users`, `C/access/roles` | List or create collections. Managers can add grants and DELETE `C/access/{grantId}`. Use `C/eligible-users` for platform sharing. |
| `C/albums`, `C/albums/summaries` | List or create albums and page through summaries |
| `C/albums/{albumId}` | Contributors can [PATCH a named album](frontend/src/features/memories/albums/albumApi.ts) with `name` or `coverAssetId`, or DELETE the album while keeping its memories. |
| `C/memories` | POST a memory or GET the list |
| `C/memories/uploads` | POST memory details and first asset metadata together. Returns `memoryId` and `assetId` for upload and completion. |
| `C/memories/duplicate-candidates`, `C/memories/duplicate-matches` | POST byte sizes to find candidates, then submit size and digest pairs for paged matches. See the [duplicate client](frontend/src/features/memories/duplicates/duplicateApi.ts). |
| `C/memories/duplicate-link`, `C/memories/duplicate-recheck` | POST to add a matching memory to a named album or to check uploaded asset IDs for concurrent matches. |
| `C/memories/latest`, `C/memories/selection` | Fetch the latest five or all active IDs, optionally filtered by album |
| `C/memories/date-bounds` | GET the earliest and latest calendar dates across all browsable memories in the collection. The optional `zone` uses an IANA time zone and defaults to UTC. An empty collection returns null for both `from` and `to`. |
| `C/memories/previews` | Browse by cursor, album and media type. Pages default to 36 items, maximum 60. |
| `M`, `M/album-memberships` | GET details, PATCH details, DELETE to trash, or POST membership changes |
| `M/assets`, `M/assets/{assetId}` | POST to initiate. Append `/upload` for PUT, `/complete` for POST and `/download-url` for GET. |
| `C/memories/download-archive` | POST selected memory IDs for a ZIP |
| `C/memories/trash` | Contributors POST `memoryIds` in [batches of up to 100](frontend/src/features/memories/trash/trashApi.ts). Each batch moves the selected memories to trash in one transaction. Retrying a batch preserves existing deletion dates and recovery deadlines. |
| `C/memories/deleted?page=0&size=24` | GET a page of recoverable memories, most recently deleted first. Pages start at zero and hold up to 60 memories. |
| `C/memories/deleted/selection` | GET the ID and deletion timestamp of each recoverable memory in this collection when selecting across pages |
| `C/memories/deleted/{memoryId}` | POST `/restore` under this path to restore, or DELETE this path to remove permanently. Both actions send the selected entry's exact `deletedAt` as `expectedDeletedAt`. A changed timestamp returns HTTP 409. |
| `C/people`, `C/people/{personId}/suggestion`, `C/face-tags`, `C/face-reviews`, `C/faces/{faceId}/decision`, `C/faces/{faceId}/pair` | [Find people and animals, pair ungrouped pets, review suggested groups and correct matches](docs/face-recognition.md#api) |

The latest, preview and album selection endpoints accept optional `from` and `to` dates in `YYYY-MM-DD` format. Both dates are inclusive. Supply the browser's IANA time zone in `zone` or omit it for UTC.

## Configuration

See [base settings](backend/src/main/resources/application.properties), [Kubernetes settings](backend/src/main/resources/application-k8s.properties) and [platform settings](backend/src/main/resources/application-platform.properties). Compose selects `k8s`. The backend selects `k8s,platform` in [its config block](platform-values.yaml). The chart supplies the [standard environment variables](https://github.com/hehmde-lab/agent-team/blob/main/docs/organization/platform-contract.md#runtime-interface) to the backend and the database and media groups to the recognition worker. The frontend needs none.

| Input | Effect |
| --- | --- |
| `POSTGRES_URL`, `POSTGRES_USERNAME`, `POSTGRES_PASSWORD` | PostgreSQL URI without the JDBC prefix and restricted credentials for Flyway and the API |
| `JWT_TTL_SECONDS` | Local token lifetime, default 3600 |
| `SILO_ENDPOINT`, `SILO_BUCKET` | Internal S3 endpoint and private bucket |
| `SILO_ACCESS_KEY`, `SILO_SECRET_KEY` | Silo credentials for that bucket |
| `MEDIA_PUBLIC_ENDPOINTS`, `MEDIA_PUBLIC_PATH_PREFIX` | Allowed browser origins and path added after signing |
| `MEDIA_MAX_UPLOAD_BYTES`, `MEDIA_URL_EXPIRY_SECONDS` | Maximum upload bytes and signed read lifetime, default 5368709120 and 900 |
| `MEDIA_PREVIEW_WORKER_COUNT`, `MEDIA_PREVIEW_MAX_SOURCE_BYTES` | Two workers by default, range 1–4. Originals above 1 GiB skip preview processing by default. |
| `PUBLIC_ORIGIN`, `LOGOUT_URL` | Exact platform HTTPS origin without a trailing slash and the Authentik sign-out URL |
| `BOOTSTRAP_OWNER_SUBJECT` | Protected platform administrator UID, 64 lowercase hexadecimal characters |

## Tests

Install the [shared verification runner and clients](https://github.com/hehmde-lab/agent-team/blob/main/docs/engineering/verification.md). Use JDK 21, Node 22.13+ and npm. Keep a reviewed Home Platform checkout alongside this repository or set `LAB_PLATFORM_ROOT` to its root. Run from the Gugum root.

```sh
npm --prefix frontend ci
lab verify
```

Install [worker dependencies](face-recognition/requirements.txt) in the verification environment for worker tests. See the [isolated worker checks](docs/face-recognition.md#verification). The Gradle wrapper runs the backend tests with H2. Exercise migrations against PostgreSQL and complete the local media check before changing persistence or storage behavior. The [offline chart tests](tests/test_deploy_chart.py) check digest pins, credential references and provisioning. Verify identity, gateway activation and live access separately.

## Deploy to Home Platform

Use the [organization contract](https://github.com/hehmde-lab/agent-team/blob/main/docs/organization/platform-contract.md) and [shared onboarding and upgrade procedure](https://github.com/hehmde-lab/agent-team/blob/main/docs/organization/application-onboarding.md) with [platform-values.yaml](platform-values.yaml). The release and namespace are both `gugum`. Only a trusted operator should deploy. Keep the platform profile inaccessible through direct Ingress, Service and Pod access, including while routes are closed.

### Gugum release inputs

The application chart defaults to [platform-icon.png](platform-icon.png) for Authentik and Atlas. When the [favicon](frontend/public/favicon.svg) changes, export the square PNG again and commit it. For a local setup, copy the PNG beside `platform-values.yaml`. For GitHub deployments, setup reads both files from the same commit. Follow the [icon standard](https://github.com/hehmde-lab/agent-team/blob/main/docs/organization/platform-contract.md#application-icons) when changing the image.

Use the application chart with a `gateway.routes` list. Gugum uses the default base path `/gugum`, matching the frontend build. The `/` route serves the frontend at `/gugum`. The more specific `/api` route forwards `/gugum/api/…` to the backend as `/api/…`. Both require `gugum-users` membership. Signed media goes directly to Silo through the separate `/signed-media/gugum` route.

Only frontend and backend receive gateway traffic. Only the backend needs `gateway` in `config.uses`. It reads the public origin and logout URL at runtime and combines the gateway and media settings to issue signed links. Nginx serves the compiled frontend under `/gugum/` without those environment variables. The `components.face-recognition.cronJob` block schedules the worker. Follow the [worker upgrade procedure](docs/face-recognition.md#deployment) before upgrading.

Use a backend image built with `USER 10001:10001` before enabling the chart's non-root default. The frontend already declares UID 101. Keep each image's UID when deploying or rolling back.

- Run [Publish Gugum images](.github/workflows/publish-images.yml) on `main`. Check the repository, release ID, source SHA, ARM64 images and scan reports. Supply `components.backend.image.digest`, `components.frontend.image.digest` and `components.face-recognition.image.digest` from the same verified `release.json` in the `release-manifest` artifact.
- For a first install, review the latest successful publication and scans before running `scripts/setup-application.sh register --app gugum --latest-release hehmde-lab/gugum` from the Home Platform checkout. Confirm the selected release matches the reviewed one. Follow the [platform setup guide](https://github.com/hehmde-lab/home-platform/blob/main/docs/application-chart.md#deploy-a-protected-application) for prerequisites and access verification.
- The setup script discovers the shared HTTPS portal origin. The chart derives the public origin, logout URL and signed media path from the gateway and release name. Use a chart and backend image that both support `config.uses`.
- Check the protected owner UID, `gugum-admins` and `gugum-users`. The setup script requires a ready platform reconciler. Follow the [gateway controls](https://github.com/hehmde-lab/home-platform/blob/main/helm/home-platform/AUTHORIZATION.md) and run `scripts/setup-application.sh activate --app gugum` only after a successful closed automatic revision and operator approval. For an unchanged live registration use [routine updates](https://github.com/hehmde-lab/agent-team/blob/main/docs/organization/application-onboarding.md#routine-updates).

Check member and nonmember behavior on `/gugum` and `/gugum/api/auth/me`, logout, spoofed identity rejection and denial of direct access. Test an upload with CSRF protection and a known length. Check buffering, body limits and idle timeouts for large uploads. The backend's 30-minute elapsed-time check cannot interrupt a stalled read. Verify signed `/signed-media/gugum` reads, rejection of unsigned and expired links, previews, ZIP streaming and trash recovery.

## Troubleshooting

| Symptom | First check |
| --- | --- |
| PostgreSQL is healthy but the backend cannot sign in | Run `docker compose logs postgres` and check for an unreadable initialization file. Run `docker compose exec postgres psql -U postgres -d family_service -c "\du family"`. Initialization runs only on an empty data volume. Preserve existing data before repairing a missing role. |
| Owner password changes in `.env` have no effect | The bootstrap creates a missing account. It does not reset an existing password. |
| API returns 404 locally | Restart Vite after setting the empty prefix. Confirm the proxy target is the backend and port 8080 is available. |
| Signed reads fail | Check the Host header, empty local media prefix, private bucket and clock. Direct local API callers requesting signed links need `Host: localhost:9000`. |
| Platform user cannot share or see a collection | Check group membership, first login and subject-based grants. Map legacy email ownership deliberately before switching identity modes. |

For a [restore drill](https://github.com/hehmde-lab/home-platform/blob/main/docs/runbooks/backup-restore.md), pause API writes and background jobs. Restore the matching database, bucket and identity state in isolation. Check Flyway history, Ukrainian text, subject ownership, grants, asset and preview counts, signed reads and deleted-memory deadlines before resuming service.

[Agent instructions](AGENTS.md) · [System design](https://github.com/hehmde-lab/agent-team/blob/main/docs/organization/architecture.md) · [Build and release](https://github.com/hehmde-lab/agent-team/blob/main/docs/organization/ci-cd.md)
