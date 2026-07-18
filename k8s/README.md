# Gugum Kubernetes deployment

Gugum deploys its application and platform-consumption resources through the `k8s/chart/gugum` Helm chart. The shared
`home-platform` repository owns only reusable infrastructure: MySQL and MinIO deployments, storage, the `platform`
namespace, generic network policy, Kind/K3s configuration, backup/restore runbooks, generic application onboarding,
and base provisioning images. The `home-platform` Helm chart centrally owns the local storage, shared workloads,
generic network policy, and ingress routes.

The chart's optional, idempotent pre-install/pre-upgrade hooks run in the `platform` namespace to provision the
`family_service` database and `gugum_app` account, the `gugum-media` bucket, and its restricted MinIO user, policy,
and quota. The application workloads run in the `gugum` namespace. `home-platform/k8s/ingress/` centrally owns
the local and public ingress routes, their TLS Secret references, and path-rewrite middleware.

Read [the platform integration contract](../docs/platform-integration.md) before deployment.

## Prerequisites and Secrets

- A Kubernetes cluster prepared by `home-platform`, with its base healthy in the `platform` namespace.
- `kubectl`, Helm 3, and Docker; Kind development additionally requires the cluster named `home-platform`.
- A secret-management process that supplies restricted Gugum credentials. Never commit any secret value or copy a
  MySQL/MinIO administrator credential into the `gugum` namespace.

Before the first deployment, create the namespace so the restricted application Secret can be placed there. Helm will
apply the required namespace labels during installation; create it explicitly first if your secret-management process
requires the namespace to exist:

```bash
kubectl create namespace gugum --dry-run=client -o yaml | kubectl apply -f -
kubectl label namespace gugum home-platform/mysql-client=true home-platform/minio-client=true --overwrite
```

Provide matching restricted values through the approved secret-management process:

| Namespace | Secret | Required keys |
| --- | --- | --- |
| `gugum` | `gugum-backend-secret` | `GUGUM_JWT_SECRET`, `GUGUM_BOOTSTRAP_OWNER_EMAIL`, `GUGUM_BOOTSTRAP_OWNER_PASSWORD` |
| `gugum` | `hehmde-com-tls` | `tls.crt`, `tls.key` for `hehmde.com` |
| `platform` | `media-hehmde-com-tls` | `tls.crt`, `tls.key` for `media.hehmde.com` |

`MYSQL_USERNAME` is `gugum_app`. By default, the chart creates `gugum/gugum-platform-secret` only when it is absent,
generating one restricted MySQL password and one MinIO access/secret-key pair. The platform-side provisioning Jobs
read that named application Secret through the chart-managed ServiceAccount and RoleBinding, then use the shared
platform administrator Secrets to configure the matching MySQL and MinIO users. Kubernetes cannot scope a
Secret-create permission by name; reads and updates are restricted to the generated Secret. The platform-side
provisioning Jobs also reference the platform administrator Secrets
`platform-mysql-admin` and `platform-minio-admin`; they are never copied into Gugum.

## Deployment order

Install resources in this order:

```bash
helm upgrade --install home-platform ../home-platform/k8s/chart/home-platform --namespace platform --create-namespace --set ingress.enabled=false --wait --timeout 10m
helm upgrade --install gugum ./k8s/chart/gugum --namespace gugum --create-namespace --wait --timeout 10m
```

Then apply the platform-managed ingress:

```bash
helm upgrade home-platform ../home-platform/k8s/chart/home-platform --namespace platform --reuse-values --set ingress.enabled=true --wait --timeout 10m
```

The chart waits for provisioning hooks to complete. Every install and upgrade re-runs their idempotent database and
bucket setup; completed hook Jobs are automatically removed. Set `platformResources.enabled=false` if a separate
approved workflow owns provisioning. All non-secret deployment settings are documented in
[`chart/gugum/values.yaml`](chart/gugum/values.yaml); use a separate override file for environment-specific values.
Never place secret material in a values file. If you disable `platformResources.applicationCredentials`, create
`gugum-platform-secret` through the approved secret-management process before running Gugum.

```bash
helm upgrade gugum ./k8s/chart/gugum --namespace gugum --values ./my-environment-values.yaml --wait --timeout 10m
```

For an upgrade from the former duplicate-secret flow, the chart retains the existing
`gugum/gugum-platform-secret` and uses it as the sole restricted credential source. Once that upgrade and the backend
rollout have succeeded, remove the obsolete `platform/gugum-platform-provisioning` Secret through the approved
secret-management process. Do not remove it while still using the legacy Kustomize provisioning manifests.

## Build and deploy the application

For local Kind:

```powershell
docker build -t gugum-backend:latest backend
docker build -t gugum-frontend:latest frontend
kind load docker-image gugum-backend:latest --name home-platform
kind load docker-image gugum-frontend:latest --name home-platform
helm upgrade --install gugum ./k8s/chart/gugum --namespace gugum --create-namespace --values k8s/chart/gugum/values-kind.yaml --wait --timeout 10m
kubectl rollout status deployment/gugum-backend -n gugum --timeout=300s
kubectl rollout status deployment/gugum-frontend -n gugum --timeout=300s
```

The Kind values override signs browser media URLs for the documented local media ingress at
`http://media.hehmde-pi.local:8080`. If a separate test cluster uses a different mapped host port, set
`GUGUM_MEDIA_PUBLIC_ENDPOINT` to that exact local origin on the backend Deployment and include the matching
Gugum browser origin in MinIO CORS.

For Raspberry Pi, build or publish ARM64 backend and frontend images and make them available to K3s. The frontend
serves the single-page application and proxies its same-origin `/api` requests to the backend Service. The backend
signs media URLs for the platform-owned `https://media.hehmde.com` endpoint.

The backend connects to shared services through:

```text
jdbc:mysql://mysql.platform.svc.cluster.local:3306/family_service
http://minio.platform.svc.cluster.local:9000
```

## Local browser access and verification

The local platform maps ingress ports to host `8080`/`8443`. Add `hehmde-pi.local` to the client hosts file and
verify the path-routed health endpoint:

```bash
curl --resolve hehmde-pi.local:8080:127.0.0.1 http://hehmde-pi.local:8080/gugum/api/health
```

`http://hehmde-pi.local:8080/gugum/api/collections` requires a bearer token and returns `401` when opened directly
without one.
For Vite development, the reusable platform MinIO CORS configuration must contain the exact browser origin. If the
workstation LAN address changes, update that generic CORS configuration and Gugum's signed public endpoint together.

```bash
kubectl get pods -n platform
kubectl get pods -n gugum
helm status gugum -n gugum
kubectl logs -n gugum deployment/gugum-backend
kubectl logs -n gugum deployment/gugum-frontend
```

Verify login, Flyway migration, collection listing, signed direct upload, preview generation, viewing, download,
deletion, and restore. Platform service administration and database/object backups remain in the canonical
`home-platform` runbooks.
