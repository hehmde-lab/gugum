# Home platform integration

Gugum consumes reusable infrastructure from the separate `home-platform` workspace. The platform repository is the
canonical source for Raspberry Pi configuration, K3s, persistent volumes and storage classes, shared MySQL/MinIO
workloads, the `platform` namespace, generic network policies, base provisioning images, and backup/restore runbooks.

Gugum owns backend/frontend workloads, Flyway migrations, application Secrets, and media object lifecycle.
`home-platform` is the top-level deployment chart: it owns the Gugum namespace labels, restricted database/MinIO
credentials, database/account and bucket/policy/quota onboarding, the non-secret runtime contract, ingress routing,
and TLS Secret references. Gugum never mounts platform storage directories and never receives platform administrator
credentials.

## Required platform contract

| Resource | Value |
| --- | --- |
| MySQL database | `family_service` |
| MySQL account | `gugum_app` |
| MySQL endpoint | `mysql.platform.svc.cluster.local:3306` |
| MinIO bucket | `gugum-media` |
| MinIO endpoint | `http://minio.platform.svc.cluster.local:9000` |
| LAN Gugum endpoint | `http://hehmde-pi.local/gugum` |
| Public Gugum endpoint | `https://hehmde.com/gugum` |
| LAN Gugum API route | `http://hehmde-pi.local/gugum/api` |
| Public Gugum API route | `https://hehmde.com/gugum/api` |
| LAN signed-media route | `http://hehmde-pi.local/media` |
| Public signed-media route | `https://hehmde.com/media` |

The `home-platform` chart creates `gugum/gugum-platform-secret` when it is absent, with `MYSQL_USERNAME`,
`MYSQL_PASSWORD`, and a MinIO key pair. It also creates `gugum/gugum-platform-contract`, containing the non-secret
database and media endpoint configuration consumed by the Gugum backend. Its provisioning Jobs use the shared platform
administrator Secrets plus narrowly scoped cross-namespace read access to the restricted application Secret.

All browser-facing services use the same `hehmde.com` origin; no external `*.hehmde.com` subdomain is required.
The shared route map is `/gugum` for the application, `/gugum/api` for its API, and `/media` for signed media.
The platform ingress strips the `/gugum` prefix before forwarding to the `gugum-frontend` Service. That service
serves the SPA and proxies browser-facing `/api/*` requests to the cluster-internal `gugum-backend` Service.

The platform contract must set `GUGUM_MEDIA_PUBLIC_ENDPOINT` to the shared origin (`https://hehmde.com` in
production, `http://hehmde-pi.local` for the Pi LAN ingress) and `GUGUM_MEDIA_PUBLIC_PATH_PREFIX=/media`. Gugum signs the
MinIO path without that prefix and publishes the URL under `/media`. The `/media` ingress route must remove exactly
the `/media` prefix, forward the unchanged query string, HTTP method, and body to MinIO, and preserve the incoming
`Host` header. Those details preserve the S3 canonical request used by the signed URL. The route must expose only
signed object requests; the bucket remains private.

After platform administrator and Gugum application/TLS Secrets have been supplied, run
`scripts/deploy-pi.ps1 -PiTarget <pi-user>@hehmde-pi.local` from the Gugum repository. It builds both ARM64 workload
images from the shared `VERSION` tag, imports them into the Pi's K3s image store, upgrades the application chart, and
restarts both Gugum Deployments so a same-version redeployment uses its newly imported images. The full prerequisites
and options are in [`helm/gugum/README.md`](../helm/gugum/README.md).
The top-level platform chart creates the Gugum namespace, platform
contract, restricted credentials, and idempotent onboarding resources:

```bash
helm upgrade --install home-platform ../home-platform/helm/home-platform --namespace platform --create-namespace --set ingress.enabled=false --wait --timeout 10m
helm upgrade --install gugum ./helm/gugum --namespace gugum --create-namespace --wait --timeout 10m
helm upgrade home-platform ../home-platform/helm/home-platform --namespace platform --reuse-values --set ingress.enabled=true --wait --timeout 10m
```

All shared-service, onboarding, endpoint, credential-reference, and ingress settings are configured once in
`home-platform/helm/home-platform/values.yaml`. Gugum's values contain only workload settings and the names of
the contract ConfigMap and restricted Secret it consumes. Actual secret values remain outside both Helm charts.

Docker Compose remains an isolated local-development stack and deliberately does not consume the shared production
platform.
