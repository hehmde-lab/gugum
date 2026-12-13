# Gugum

Agent instructions and architecture are maintained in the shared [agent-team documentation](../agent-team/docs/gugum/instructions.md).

Gugum is a self-hosted family-memory service. It stores memory metadata and access rules in PostgreSQL, while photos and videos live as private Silo objects on local persistent storage.

The current product supports local bearer-token login and platform-proxy identity, family and private collections, role- and user-based collection permissions, albums, direct signed media uploads/downloads, recoverable seven-day memory deletion, and a Ukrainian React UI.

## Read first

- [Architecture and product handoff](../agent-team/docs/gugum/architecture.md) — the current technical and product contract; start here before changing the project.
- [User stories](../agent-team/docs/gugum/user-stories.md) — accepted behaviour.
- [Backlog](../agent-team/docs/gugum/backlog.md) — deferred work and known gaps.
- [Kubernetes / Kind guide](../agent-team/docs/gugum/helm.md) — home-server and local-cluster deployment.

## Stack

- Frontend: React 18, TypeScript, Vite
- Backend: Java 21, Spring Boot 3.4, Spring Security
- Database: PostgreSQL with Flyway migrations; H2 is used for lightweight tests
- Media: Silo S3-compatible object storage using server-issued signed URLs
- Deployment: Docker Compose for a local stack, Kubernetes/Kind for the home-server path

## Repository layout

- `frontend/` — browser UI and API client
- `backend/` — API, authorization, domain services, storage adapter, migrations, and tests
- `platform-values.yaml` — application Helm values
- `scripts/` — deployment tooling
- `../agent-team/docs/` — shared architecture, project documentation, and runbooks

## Quick local start

1. Copy `.env.example` to a local `.env` file and replace all placeholder credentials. `GUGUM_JWT_SECRET` must be at least 32 characters; the bootstrap owner password must be at least 12 characters.
2. Start the stack: `docker compose up --build`.
3. Docker Compose does not run the Kubernetes bucket-creation Job. Open the Silo console at `http://localhost:9001` and create the private `gugum-media` bucket before testing uploads.
4. Create `frontend/.env.local` with the following non-secret Vite proxy settings:

   ```dotenv
   VITE_API_PROXY_TARGET=http://localhost:8080
   VITE_API_PROXY_HOST=localhost:9000
   VITE_API_PROXY_PREFIX=
   ```

   The empty prefix sends `/api` directly to the Compose backend. The Host header selects the
   configured local media-signing origin; direct API clients requesting media URLs must also use
   `Host: localhost:9000`.
5. In a second terminal, run `npm install` once and then `npm run dev` from `frontend/`. Open `http://localhost:5173`.

Silo permits the Vite origin for direct signed uploads. Its data is stored in the ignored `local-storage/silo` directory; do not modify its object files directly.

## Verify changes

```powershell
Set-Location backend
.\gradlew.bat test

Set-Location ..\frontend
npm run build
```

## Deploy to the Raspberry Pi

The platform authorization gateway is experimental. Do not expose the platform profile until the security prerequisites in `home-platform/helm/home-platform/AUTHORIZATION.md` have been completed and verified. In Tailscale HTTPS mode, configure the tailnet's actual `ts.net` hostname as the public origin.

Platform users and application groups are managed in authentik. The gateway authenticates requests and supplies the stable authentik UID and current group memberships; Gugum creates a local reference on first access and retains collection-specific permissions by UID. An authorized collection manager can look up eligible users and grant access before their first Gugum login. The platform profile has no local owner bootstrap or password login. Preserve authentik's identity state during backup and restore; changing the installation identity can change user UIDs. Existing email-based private ownership and grants are not automatically mapped to platform identities and fail closed; a verified mapping is required before using restored data.

Directory lookup requires `GUGUM_DIRECTORY_API_URL` (the HTTPS origin of the internal platform directory), `GUGUM_DIRECTORY_API_TOKEN` (a narrowly scoped read-only authentik service-account token) and, when using an internal CA, `GUGUM_DIRECTORY_CA_PEM` (the CA certificate). Supply token and CA through Kubernetes Secrets, not Helm values or Git. The directory uses hostname-verified TLS, does not follow redirects, and returns an unavailable response if lookup fails. The authentik token permissions, TLS, identity headers and cluster network isolation must be verified before use.

Run the `Publish Gugum images` workflow manually in the Gugum repository on `main`. It calls the Home Platform reusable workflow pinned to a reviewed commit. After the build and scans succeed, download its `release-manifest` artifact and deploy the recorded image digests:

```powershell
.\scripts\deploy-pi.ps1 -ReleaseManifest C:\path\to\release.json
```

The script uses the latest published private application OCI chart and upgrades Helm using the backend and frontend digests in that manifest; it waits for both rollouts. Authenticate the local Helm client to GHCR with a classic token with `read:packages` and access to the package. This is separate from the Pi Helm login and Kubernetes image pull Secrets. Pass `-PlatformChart` to use a local chart instead. `platform-values.yaml` requires an operator-supplied HTTPS origin override. Routing and Tailscale access are owned by the Home Platform authorization gateway; do not expose Gugum directly. The Pi must be able to pull the images from GHCR. See the [Helm deployment guide](../agent-team/docs/gugum/helm.md) for prerequisites, registry access, and rollback.

For a Kind cluster, the [Kubernetes guide](../agent-team/docs/gugum/helm.md) describes the prerequisites. A local routing and media origin override must be supplied separately, and images must be loaded into the Kind node before deployment.
