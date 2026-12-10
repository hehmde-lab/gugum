# Gugum

Agent instructions and architecture are maintained in the shared [agent-team documentation](../agent-team/docs/gugum/instructions.md).

Gugum is a self-hosted family-memory service. It stores memory metadata and access rules in MySQL, while photos and videos live as private Silo objects on local persistent storage.

The current product supports bearer-token login, family and private collections, role- and user-based collection permissions, albums, direct signed media uploads/downloads, recoverable seven-day memory deletion, and a Ukrainian React UI.

## Read first

- [Architecture and product handoff](../agent-team/docs/gugum/architecture.md) — the current technical and product contract; start here before changing the project.
- [User stories](../agent-team/docs/gugum/user-stories.md) — accepted behaviour.
- [Backlog](../agent-team/docs/gugum/backlog.md) — deferred work and known gaps.
- [Kubernetes / Kind guide](../agent-team/docs/gugum/helm.md) — home-server and local-cluster deployment.

## Stack

- Frontend: React 18, TypeScript, Vite
- Backend: Java 21, Spring Boot 3.4, Spring Security
- Database: MySQL with Flyway migrations; H2 is the default lightweight development database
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

Run the application image workflow manually in Home Platform and select `gugum`. After the build and scans succeed, download its `release-manifest` artifact and deploy the recorded image digests:

```powershell
.\scripts\deploy-pi.ps1 -ReleaseManifest C:\path\to\release.json
```

The script upgrades Helm using the backend and frontend digests in that manifest and waits for both rollouts. `platform-values.yaml` contains the Pi's local routing and pull-secret references. To add Tailscale access, pass `-TailscaleFqdn gugum.<tailnet>.ts.net`. The Pi must be able to pull the images from GHCR. See the [Helm deployment guide](../agent-team/docs/gugum/helm.md) for prerequisites, registry access, and rollback.

For a Kind cluster, the [Kubernetes guide](../agent-team/docs/gugum/helm.md) describes the prerequisites. A local routing and media origin override must be supplied separately, and images must be loaded into the Kind node before deployment.
