# Gugum

Gugum is a private family photo and video archive with a Ukrainian interface. Family members can browse recent memories, organize albums, share private collections, download selected files as a ZIP and recover deleted memories for seven days.

[Run locally](#run-locally) · [Architecture](#architecture) · [API](#api-overview) · [Deploy](#deploy-to-home-platform) · [Troubleshooting](#troubleshooting) · [User stories](docs/user-stories.md) · [Backlog](docs/backlog.md)

## Run locally

Use Docker Compose v2, Node.js 22 and npm. Start in the repository root. This development stack uses local passwords and gives the backend Silo administrator credentials. Keep it on a trusted development machine with disposable data. Compose publishes ports 8080, 9000 and 9001 on host interfaces.

### 1. Configure the services

Copy [.env.example](.env.example) to an ignored `.env`. Replace every placeholder. Choose a random `GUGUM_JWT_SECRET` of at least 32 characters, an owner email and a password of at least 12 characters. Use separate passwords for the PostgreSQL administrator, application role and Silo.

In the repository root, create `compose.local.yaml` for local use only. Leave it uncommitted. The Compose backend uses the `k8s` profile, which defaults to a gateway prefix. Local signed reads go directly to Silo, so they need an empty prefix.

```yaml
services:
  backend:
    environment:
      GUGUM_MEDIA_PUBLIC_PATH_PREFIX: ""
```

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

## Architecture

```mermaid
flowchart LR
  Browser -->|Private HTTPS| Gateway[Shared gateway]
  Gateway <-->|Sign-in and groups| Identity[Authentik]
  Gateway -->|/gugum| UI[Static Nginx frontend]
  Gateway -->|/gugum/api| API[Spring Boot API]
  API -->|Metadata and grants| SQL[(PostgreSQL)]
  API -->|Uploads and previews| S3[Private Silo bucket]
  Gateway -->|/media signed reads| S3
```

| Component | Responsibility |
| --- | --- |
| [Frontend](frontend/) | React 18, TypeScript and Vite. [Nginx](frontend/nginx.conf) serves the production bundle on port 8080 as UID 101. The shared gateway handles API and media traffic. |
| [Backend](backend/) | Java 21, Spring Boot 3.4 and Spring Security. The [runtime image](backend/Dockerfile) includes FFmpeg for previews. Port 8080 serves the API and health probes. |
| [Migrations](backend/src/main/resources/db/migration/) | Flyway manages `family_service`. Hibernate validates the schema. Compose uses PostgreSQL 16. The platform supplies its shared PostgreSQL server. |
| [Deployment values](platform-values.yaml) | Component images, resources, probes, runtime configuration, storage requests and gateway registration. |
| [Deployment script](scripts/deploy-pi.ps1) | Reads published release digests and runs Helm. See the [gateway procedure](GATEWAY.md) before using it. |

### Accounts and collection access

| Behavior | Local development | Home Platform |
| --- | --- | --- |
| Sign-in | Email and BCrypt password. A signed bearer token lasts one hour by default. | Authentik session. The gateway supplies UID, email and groups. |
| Membership | The owner creates members at `/admin` in Vite. A temporary password appears once. | Authentik manages users. Every user needs `gugum-users`. Members of `gugum-admins` and the configured bootstrap UID get `OWNER`. |
| Sharing | Direct grants use email. | Direct grants use stable subjects. The picker lists enabled accounts after their first successful visit. There is no live directory lookup. |
| Writes | Bearer token | Exact HTTPS Origin and CSRF cookie/header pair. The client fetches `/api/auth/csrf` and sends `X-XSRF-TOKEN`. |

Everyone signed in can view and contribute to **Family memories**. Application owners manage its grants. A private collection belongs to its creator. The creator manages grants to people or roles. `VIEW` allows browsing and downloads. `CONTRIBUTE` also permits creating, editing, organizing, deleting and restoring memories.

A collection contains albums and memories. Each new memory needs an album ID. The special ID `0` represents **Спогади без альбому**. A memory can belong to multiple named albums without copying files. Removing its last named membership returns it to the system album. Adding multiple files creates separate memories.

### Media lifecycle

1. The browser creates a memory and requests an asset with filename, MIME type and byte count. The backend accepts images and videos up to 5 GiB by default and records `PENDING_UPLOAD`.
2. The browser sends an authenticated `PUT` to the API upload path with exactly that `Content-Length`. Chunked transfer encoding is rejected. The backend streams to a new server-generated key and marks the asset `READY`. Three uploads can run per backend instance. Completion checks the resulting state.
3. After commit, FFmpeg workers generate private 480 px and 1280 px WebP previews or video posters. Browsing uses small previews. Opening a memory requests an original. Missing previews do not prevent access to originals.
4. After checking access, the backend signs reads for the matching configured host. Links last 15 minutes by default. The gateway removes only `/media` before Silo validates the signature. ZIP downloads stream through the backend.
5. Deleting a memory hides it for seven days and retains its memberships. Contributors can restore it before expiry or permanently remove it. Hourly cleanup purges expired memories. Permanent deletion removes known objects before their metadata.

Hourly cleanup also removes managed pending records older than 24 hours. Legacy pending records are preserved. Reliable orphan-object reconciliation, retry and cancellation are [planned](docs/backlog.md).

## API overview

Paths below are relative to `/api` locally or `/gugum/api` through the gateway. Use [the typed client](frontend/src/api.ts) for payloads. In the table, `C` means `/collections/{collectionId}` and `M` means `C/memories/{memoryId}`.

| Paths | Operations |
| --- | --- |
| `/health`, `/auth/mode`, `/auth/me` | GET health, authentication mode or current account |
| `/auth/login`, `/users` | Local POST login and owner-only member creation. GET users lists accounts. |
| `/collections`, `C/access/users`, `C/access/roles` | List or create collections. Managers can add grants and DELETE `C/access/{grantId}`. Use `C/eligible-users` for platform sharing. |
| `C/albums`, `C/albums/summaries` | List or create albums and page through summaries |
| `C/memories` | POST a memory or GET the list |
| `C/memories/latest`, `C/memories/selection` | Fetch the latest five or all active IDs, optionally filtered by album |
| `C/memories/previews` | Browse by cursor, album and media type. Pages default to 36 items, maximum 60. |
| `M`, `M/album-memberships` | GET details, PATCH details, DELETE to trash, or POST membership changes |
| `M/assets`, `M/assets/{assetId}` | POST to initiate. Append `/upload` for PUT, `/complete` for POST and `/download-url` for GET. |
| `C/memories/download-archive` | POST selected memory IDs for a ZIP |
| `C/memories/deleted` | GET deleted entries, POST `/{memoryId}/restore` or DELETE `/{memoryId}` under this path |

## Configuration

See [base settings](backend/src/main/resources/application.properties), [Kubernetes settings](backend/src/main/resources/application-k8s.properties) and [platform settings](backend/src/main/resources/application-platform.properties). Compose selects `k8s`. The application chart selects `k8s,platform`.

| Input | Effect |
| --- | --- |
| `SPRING_DATASOURCE_URL`, `SPRING_DATASOURCE_USERNAME`, `SPRING_DATASOURCE_PASSWORD` | PostgreSQL connection for Flyway and the API |
| `GUGUM_JWT_TTL_SECONDS` | Local token lifetime, default 3600 |
| `GUGUM_MEDIA_S3_ENDPOINT`, `GUGUM_MEDIA_BUCKET` | Internal S3 endpoint and private bucket |
| `GUGUM_MEDIA_PUBLIC_ENDPOINTS`, `GUGUM_MEDIA_PUBLIC_PATH_PREFIX` | Allowed browser origins and path added after signing |
| `GUGUM_MEDIA_MAX_UPLOAD_BYTES`, `GUGUM_MEDIA_URL_EXPIRY_SECONDS` | Maximum upload bytes and signed read lifetime, default 5368709120 and 900 |
| `GUGUM_MEDIA_PREVIEW_WORKER_COUNT`, `GUGUM_MEDIA_PREVIEW_MAX_SOURCE_BYTES` | Two workers by default, range 1–4. Originals above 1 GiB skip preview processing by default. |
| `GUGUM_PUBLIC_ORIGIN`, `GUGUM_LOGOUT_URL` | Exact platform HTTPS origin without a trailing slash and the Authentik sign-out URL |
| `GUGUM_BOOTSTRAP_OWNER_SUBJECT` | Protected platform administrator UID, 64 lowercase hexadecimal characters |

## Tests

Run these from the repository root with JDK 21, Gradle 8.10.1, Node 22 and npm. The last command needs Python 3 and PowerShell 7. It uses stand-ins for Helm and kubectl.

```sh
gradle -p backend test
npm --prefix frontend ci
npm --prefix frontend run build
python3 -m unittest discover -s tests
```

The backend tests use H2. Exercise migrations against PostgreSQL and complete the local media check before changing persistence or storage behavior.

## Deploy to Home Platform

The [application chart](https://github.com/hehmde-lab/agent-team/blob/main/docs/home-platform/application-chart.md) consumes the single `platform-values.yaml`. Use the `gugum` release and namespace. The chart derives `gugum-platform-contract` and `gugum-platform-secret`. Only the backend receives the restricted credentials.

| Dependency | Declaration |
| --- | --- |
| PostgreSQL | `family_service` database, `gugum_app` role. `POSTGRES_USERNAME` and `POSTGRES_PASSWORD` feed Spring. |
| Silo | `gugum-media` bucket and policy, 1500 GB requested quota. `SILO_ACCESS_KEY` and `SILO_SECRET_KEY` feed the media adapter. |
| Network | The backend is the PostgreSQL client. Both components are listed as Silo clients, although the static frontend no longer proxies media. |
| Identity | `platform-bootstrap.administratorSubject` supplies the owner UID. Registration is enabled, routes start disabled. |

Run [Publish Gugum images](.github/workflows/publish-images.yml) on `main` in [GitHub Actions](https://github.com/hehmde-lab/gugum/actions). Review the ARM64 images, source SHA and scan reports, then download `release-manifest`. Follow [register, deploy and activate Gugum](GATEWAY.md) with the resulting `release.json`. The checked-in example origin must be replaced. Do not expose the platform profile through a direct Ingress.

## Troubleshooting

| Symptom | First check |
| --- | --- |
| PostgreSQL is healthy but the backend cannot sign in | Run `docker compose logs postgres` and check for an unreadable initialization file. Run `docker compose exec postgres psql -U postgres -d family_service -c "\du family"`. Initialization runs only on an empty data volume. Preserve existing data before repairing a missing role. |
| Owner password changes in `.env` have no effect | The bootstrap creates a missing account. It does not reset an existing password. |
| API returns 404 locally | Restart Vite after setting the empty prefix. Confirm the proxy target is the backend and port 8080 is available. |
| Signed reads fail | Check the Host header, empty local media prefix, private bucket and clock. Direct local API callers requesting signed links need `Host: localhost:9000`. |
| Platform user cannot share or see a collection | Check group membership, first login and subject-based grants. Map legacy email ownership deliberately before switching identity modes. |

For a [restore drill](https://github.com/hehmde-lab/agent-team/blob/main/docs/home-platform/runbooks/backup-restore.md), pause API writes and background jobs. Restore the matching database, bucket and identity state in isolation. Check Flyway history, Ukrainian text, subject ownership, grants, asset and preview counts, signed reads and deleted-memory deadlines before resuming service.

[Agent instructions](AGENTS.md) · [System design](https://github.com/hehmde-lab/agent-team/blob/main/docs/architecture.md) · [Build and release](https://github.com/hehmde-lab/agent-team/blob/main/docs/ci-cd.md)
