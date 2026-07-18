# Gugum Kubernetes deployment

Gugum version-controls both its application and its consumption of the shared home platform. The shared
`home-platform` repository owns only reusable infrastructure: MySQL and MinIO deployments, storage, the `platform`
namespace, generic network policy, Kind/K3s configuration, backup/restore runbooks, generic application onboarding,
and base provisioning images.

`platform-resources/` contains Gugum-specific resources that must run in the `platform` namespace: the
`family_service` database and `gugum_app` account provisioning Job, the `gugum-media` bucket, and its restricted
MinIO user/policy and quota. The resources remain in `platform` because they operate on platform services;
`application/` contains the Gugum workload in the `gugum` namespace. `home-platform/k8s/ingress/` centrally owns
the local and public ingress routes, their TLS Secret references, and path-rewrite middleware.

Read [the platform integration contract](../docs/platform-integration.md) before deployment.

## Prerequisites and Secrets

- A Kubernetes cluster prepared by `home-platform`, with its base healthy in the `platform` namespace.
- `kubectl` and Docker; Kind development additionally requires the cluster named `home-platform`.
- A secret-management process that supplies restricted Gugum credentials. Never commit any secret value or copy a
  MySQL/MinIO administrator credential into the `gugum` namespace.

Before the first deployment, create the namespace declaratively so the restricted application secret can be placed
there:

```bash
kubectl apply -f k8s/platform-resources/namespace.yaml
```

Provide matching restricted values through the approved secret-management process:

| Namespace | Secret | Required keys |
| --- | --- | --- |
| `platform` | `gugum-platform-provisioning` | `MYSQL_PASSWORD`, `MINIO_ACCESS_KEY`, `MINIO_SECRET_KEY` |
| `gugum` | `gugum-platform-secret` | `MYSQL_USERNAME`, `MYSQL_PASSWORD`, `MINIO_ACCESS_KEY`, `MINIO_SECRET_KEY` |
| `gugum` | `gugum-backend-secret` | `GUGUM_JWT_SECRET`, `GUGUM_BOOTSTRAP_OWNER_EMAIL`, `GUGUM_BOOTSTRAP_OWNER_PASSWORD` |
| `gugum` | `hehmde-com-tls` | `tls.crt`, `tls.key` for `hehmde.com` |
| `platform` | `media-hehmde-com-tls` | `tls.crt`, `tls.key` for `media.hehmde.com` |

`MYSQL_USERNAME` is `gugum_app`. The two credential Secrets contain the same restricted MySQL password and MinIO
access-key pair. The platform-side provisioning Jobs also reference the platform administrator Secrets
`platform-mysql-admin` and `platform-minio-admin`; they are never copied into Gugum.

## Deployment order

Apply resources in this order:

```bash
kubectl apply -k ../home-platform/k8s/base
kubectl apply -k k8s/platform-resources
```

Wait for provisioning, then apply the platform-managed ingress and Gugum workload:

```bash
kubectl wait --for=condition=complete job/provision-gugum-mysql -n platform --timeout=300s
kubectl wait --for=condition=complete job/provision-gugum-minio -n platform --timeout=300s
kubectl apply -k ../home-platform/k8s/ingress
kubectl apply -k k8s/application
```

Kubernetes Job pod templates are immutable. When a provisioning manifest changes, delete only its completed Job and
then re-apply `k8s/platform-resources`:

```bash
kubectl delete job provision-gugum-mysql provision-gugum-minio -n platform --ignore-not-found
kubectl apply -k k8s/platform-resources
```

## Build and deploy the application

For local Kind:

```powershell
docker build -t gugum-backend:latest backend
docker build -t gugum-frontend:latest frontend
kind load docker-image gugum-backend:latest --name home-platform
kind load docker-image gugum-frontend:latest --name home-platform
kubectl apply -k k8s/overlays/kind
kubectl rollout status deployment/gugum-backend -n gugum --timeout=300s
kubectl rollout status deployment/gugum-frontend -n gugum --timeout=300s
```

The Kind overlay signs browser media URLs for the documented local media ingress at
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
kubectl logs -n platform job/provision-gugum-mysql
kubectl logs -n platform job/provision-gugum-minio
kubectl logs -n gugum deployment/gugum-backend
kubectl logs -n gugum deployment/gugum-frontend
```

Verify login, Flyway migration, collection listing, signed direct upload, preview generation, viewing, download,
deletion, and restore. Platform service administration and database/object backups remain in the canonical
`home-platform` runbooks.
