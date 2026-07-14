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

The application currently has Kubernetes manifests for the backend, MySQL, MinIO, storage, and ingress. The React frontend is run through Vite for local development; there is no frontend Kubernetes deployment or static-serving container yet.

## Repository map

| Path | Responsibility |
| --- | --- |
| `frontend/` | React 18, TypeScript, Vite single-page UI. `src/App.tsx` holds the current screen and dialog state; `src/api.ts` is the API client. |
| `backend/` | Java 21 / Spring Boot 3.4 API, security, domain services, Flyway migrations, and tests. |
| `backend/src/main/resources/db/migration/` | Ordered MySQL/H2 schema migrations. Never modify an applied migration; add a new one. |
| `k8s/` | Namespace, deployments/services, MinIO bucket job, persistent MinIO storage, ingress, and deployment guide. |
| `kind/` | Kind cluster configuration template for host-port and PC-directory mounts. `kind-config.local.yaml` is machine-specific. |
| `docs/user-stories.md` | Accepted product behaviour and UI requirements. |
| `docs/backlog.md` | Deferred work; do not silently treat these as completed requirements. |

## Domain model and authorization

### Users and tokens

- `app_users` stores email, BCrypt password hash, `OWNER`/`MEMBER`, and enabled state.
- `GUGUM_BOOTSTRAP_OWNER_EMAIL` and `GUGUM_BOOTSTRAP_OWNER_PASSWORD` create the first owner if missing. The password must have at least 12 characters.
- `POST /api/auth/login` returns a signed bearer token. The JWT contains the user's email subject and expires after `GUGUM_JWT_TTL_SECONDS`, defaulting to **3,600 seconds (one hour)**. There is no refresh-token flow.
- In Kubernetes, `GUGUM_JWT_SECRET` is mandatory and must contain at least 32 characters. The non-Kubernetes development profile generates an ephemeral secret only when none is configured.
- Only an `OWNER` can call `POST /api/users` to create a member. `GET /api/users` is authenticated and powers the access-dialog email suggestions.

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
album      1 ── * memory (each memory has zero or one album)
memory     1 ── * memory_asset
```

- `albums` holds collection, name, optional description, creator, and time. An album always inherits its collection permissions.
- `memories` holds collection, optional album, title, required description, creator email/role, and time.
- `memory_assets` holds the object key, original filename, declared and uploaded media details, status, and time. Its server-generated key is `families/single/memories/{memoryId}/{assetId}`.
- Asset status is either `PENDING_UPLOAD` or `READY`.

Flyway migrations currently progress from `V1` through `V5`: initial memories; users/audit fields; assets; collections/grants; albums and `memories.album_id`.

## Media upload, viewing, and deletion lifecycle

Only `image/*` and `video/*` MIME types are accepted. The maximum configured declared size is `GUGUM_MEDIA_MAX_UPLOAD_BYTES`, default **5 GiB**.

1. The UI creates a memory through the backend.
2. It calls the asset-initiation endpoint with filename, MIME type, and size. The backend creates a `PENDING_UPLOAD` record and returns a 15-minute signed `PUT` URL.
3. The browser uploads directly to the MinIO host. It never receives MinIO credentials.
4. The UI calls the completion endpoint. The backend `stat`s the object, verifies the expected byte count, and marks the asset `READY`.
5. On memory listing, the backend gives each ready asset a 15-minute signed view URL and a signed download URL. The frontend displays or downloads these URLs directly.

`PENDING_UPLOAD` is not automatically synchronized with MinIO. A failed upload, closed browser, or failed completion can therefore leave stale metadata or an orphan object; reconciliation is intentionally tracked in the backlog. Deleting a memory requires `CONTRIBUTE`: the backend deletes ready objects from MinIO, removes all associated metadata (including pending assets), and then deletes the memory. The UI asks for confirmation and preserves the scroll position after success.

The S3 client uses `us-east-1` as an S3 request-signing region. This is a protocol compatibility value, not a physical cloud region or a statement about where the home server is located.

## Current frontend behaviour

- The authenticated session is stored in browser `localStorage`. A `401` clears it and returns the user to login with a Ukrainian explanation.
- The collection sidebar shows only accessible collections. The access dialog shows current grants and blocks redundant additions before submission; the backend enforces the same rules.
- The main page has **Latest** (a list of up to five memories) and **All memories** (a media grid) views. In the grid every individual asset is a tile, including assets in albums. Image/video filtering applies per asset.
- Album cards show a large primary preview and a strip of the next previews. Selecting an album filters both memory views; **All memories** clears the album filter.
- There is no standalone “New album” action in the UI. When a contributor selects more than one media file in the new-memory dialog, an enabled-by-default switch offers to create an album for the package.
  - With that switch enabled, the entered title and description create the album; each file becomes a separate memory titled `{package title} — {file name}` and currently receives the same required description.
  - With it disabled, the files still become separate memories, optionally in the currently selected album, but no new album is created.
  - A single file creates one memory; a no-file submission creates a text-only memory.
- Contributors see deletion actions; viewers do not. Individual asset deletion, retrying a failed download, and upload retry/cancel are not implemented yet.

## HTTP API summary

All endpoints except health and login require `Authorization: Bearer <token>`.

| Method | Endpoint | Required access | Purpose |
| --- | --- | --- | --- |
| `GET` | `/api/health` | Public | Basic application health. |
| `POST` | `/api/auth/login` | Public | Exchange email/password for bearer token. |
| `GET` | `/api/users` | Authenticated | List users for access selection. |
| `POST` | `/api/users` | `OWNER` role | Create a member account. |
| `GET`, `POST` | `/api/collections` | Authenticated | List accessible collections / create a private collection. |
| `GET` | `/api/collections/{id}` | `VIEW` | Read one collection. |
| `POST` | `/api/collections/{id}/access/users` | Manage | Grant direct user permission. |
| `POST` | `/api/collections/{id}/access/roles` | Manage | Grant role permission. |
| `DELETE` | `/api/collections/{id}/access/{grantId}` | Manage | Revoke an explicit grant. |
| `GET` | `/api/collections/{id}/albums` | `VIEW` | List albums. |
| `POST` | `/api/collections/{id}/albums` | `CONTRIBUTE` | Create an album. The UI calls this only as part of multi-file package creation; the endpoint remains available. |
| `GET`, `POST` | `/api/collections/{id}/memories` | `VIEW` / `CONTRIBUTE` | List memories / create metadata. POST accepts optional `albumId`. |
| `DELETE` | `/api/collections/{id}/memories/{memoryId}` | `CONTRIBUTE` | Remove memory and its assets. |
| `POST` | `/api/collections/{id}/memories/{memoryId}/assets` | `CONTRIBUTE` | Create pending asset and signed upload URL. |
| `POST` | `/api/collections/{id}/memories/{memoryId}/assets/{assetId}/complete` | `CONTRIBUTE` | Validate object and mark asset ready. |
| `GET` | `/api/collections/{id}/memories/{memoryId}/assets/{assetId}/download-url` | `VIEW` | Issue a fresh signed download URL. |

The frontend currently uses the signed URLs included in list responses. The explicit download-URL endpoint is available for a later retry/refresh flow.

## Configuration and local development

The defaults in `application.properties` use an in-memory H2 database. The `k8s` profile (also used by Docker Compose) points to MySQL and enables health probes. Environment values belong in shell variables, a local ignored `.env`, or Kubernetes Secrets; never commit real credentials.

| Variable | Meaning |
| --- | --- |
| `GUGUM_JWT_SECRET` | JWT HMAC secret; at least 32 characters in Kubernetes. |
| `GUGUM_JWT_TTL_SECONDS` | Access-token lifetime; default 3600. |
| `GUGUM_BOOTSTRAP_OWNER_EMAIL`, `GUGUM_BOOTSTRAP_OWNER_PASSWORD` | Initial owner account values. |
| `GUGUM_MEDIA_S3_ENDPOINT` | Backend-reachable MinIO endpoint, for example internal service DNS. |
| `GUGUM_MEDIA_PUBLIC_ENDPOINT` | Browser-reachable MinIO endpoint used while signing URLs. It must exactly match the host used by the browser. |
| `GUGUM_MEDIA_ACCESS_KEY`, `GUGUM_MEDIA_SECRET_KEY` | Backend MinIO credentials. They are root credentials today and must become bucket-scoped service credentials before production. |
| `GUGUM_MEDIA_BUCKET` | Private bucket, default `gugum-media`. |
| `GUGUM_MEDIA_MAX_UPLOAD_BYTES` | Maximum declared media size, default 5 GiB. |

Useful local commands:

```powershell
# Backend tests
Set-Location backend
.\gradlew.bat test

# Frontend type-check and production build
Set-Location ..\frontend
npm run build

# Frontend development server (proxies /api to gugum.local:8080)
npm run dev

# Full local Compose stack after setting the values in .env
Set-Location ..
docker compose up --build
```

The Vite proxy targets `http://gugum.local:8080`. For Compose development, map `gugum.local` to `127.0.0.1` in the hosts file or change the proxy deliberately; MinIO's Compose public endpoint is `http://localhost:9000` and permits the Vite origin `http://localhost:5173`.
Docker Compose does not include the Kubernetes MinIO bucket-creation Job, so create the private `gugum-media` bucket through the local MinIO console at `http://localhost:9001` before testing uploads.

## Kubernetes, Kind, and storage topology

Read [k8s/README.md](../k8s/README.md) before changing deployment files. Its commands are the source of truth for cluster creation and secrets.

- Kubernetes namespace: `gugum`.
- Backend service is `gugum-backend`; MySQL service is `gugum-mysql`; MinIO service is `gugum-minio`.
- MinIO uses a single `ReadWriteOnce` host-path PV named `gugum-minio-data`, selected by node label `gugum.io/media-storage=true`. The PV is `Retain` to avoid accidental data deletion.
- On a Raspberry Pi, mount the USB 3 SSD/HDD at `/var/lib/gugum/minio` before deploying and label that Pi node. Back up this disk separately from MySQL.
- For Kind, the cluster must be created with the configured host-directory mount and ingress port mappings. Host `8080` maps to ingress port `80`; `8443` maps to `443`. This mapping belongs to the Kind cluster configuration and cannot be added to an existing cluster.
- Local hosts are `gugum.local` for the API and `media.gugum.local` for signed MinIO requests. Add both to the hosts file as `127.0.0.1`.
- MinIO CORS allows `http://localhost:5173` and `http://gugum.local:8080`. If the browser origin changes, update CORS and the signed public endpoint together.
- A Kind node does not automatically see images in the host Docker image store. After `docker build -t gugum-backend:latest backend`, use `kind load docker-image gugum-backend:latest --name gugum`, then restart or roll out the backend deployment when reusing the `latest` tag.

## Known gaps and change guidance

The following are deliberately incomplete and should be considered before expanding adjacent functionality:

- Memory descriptions are still required by the API and UI.
- There is no reconciliation, retry, cancellation, or expiry cleanup for `PENDING_UPLOAD` assets.
- A contributor cannot delete a single asset from a memory; only the whole memory can be deleted.
- The frontend has no retry for an expired/failed signed download URL even though the backend endpoint exists.
- MinIO root credentials are still used by the backend. Replace them with a least-privilege `gugum-media` service account before a real deployment.
- There is no frontend Kubernetes deployment, no refresh-token/session renewal, no pagination, no automated backup/restore, and no multi-family partitioning.
- Album creation/movement/deletion is minimal: creation exists at API level, while the UI intentionally creates new albums only from a multi-file package. Do not reintroduce a standalone UI action unless product requirements change.

When implementing a feature, keep the authorization check at the service boundary, add tests for new business/API paths, add a Flyway migration for schema changes, update the relevant user story and this document if the architecture or product contract changes, and add deferred work to `docs/backlog.md`.
