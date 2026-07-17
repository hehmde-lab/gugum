# Gugum Kubernetes deployment

These manifests deploy only the Gugum application namespace, backend, Service, and application ingress. Shared
MySQL, MinIO, persistent storage, Kind/K3s, media ingress, provisioning, and backup procedures live in the separate
`home-platform` workspace.

Read [the platform integration contract](../docs/platform-integration.md) before deployment.

## Prerequisites

- A Kubernetes cluster prepared by `home-platform`.
- The platform base is healthy in the `platform` namespace.
- The platform's Gugum provisioning Jobs completed successfully.
- `gugum-platform-secret` exists in `gugum` with the restricted database and object-store credentials.
- `kubectl` and Docker; Kind development additionally requires the cluster named `home-platform`.

## Create Gugum application Secrets

Create the namespace:

```bash
kubectl apply -f k8s/namespace.yaml
```

Create the application authentication Secret without committing its values:

```bash
kubectl create secret generic gugum-backend-secret -n gugum \
  --from-literal=GUGUM_JWT_SECRET='<at least 32 random characters>' \
  --from-literal=GUGUM_BOOTSTRAP_OWNER_EMAIL='owner@example.com' \
  --from-literal=GUGUM_BOOTSTRAP_OWNER_PASSWORD='<at least 12 characters>'
```

The separate platform provisioning guide creates `gugum-platform-secret` with:

```text
MYSQL_USERNAME
MYSQL_PASSWORD
MINIO_ACCESS_KEY
MINIO_SECRET_KEY
```

Do not create a MySQL root or MinIO root Secret in the Gugum namespace.

## Build and deploy

For local Kind:

```powershell
docker build -t gugum-backend:latest backend
kind load docker-image gugum-backend:latest --name home-platform
kubectl apply -k k8s
kubectl rollout status deployment/gugum-backend -n gugum --timeout=300s
```

For Raspberry Pi, build or publish an ARM64 backend image, make it available to K3s, and apply the same application
manifests. Replace `GUGUM_MEDIA_PUBLIC_ENDPOINT` in `backend-deployment.yaml` with the browser-reachable media ingress
when the Pi does not expose `media.gugum.local` on port 8080.

The backend connects to shared services through:

```text
jdbc:mysql://mysql.platform.svc.cluster.local:3306/family_service
http://minio.platform.svc.cluster.local:9000
```

## Local browser access

The local platform maps ingress ports to host `8080`/`8443`. Add the application host to the client hosts file and
verify health:

```bash
curl --resolve gugum.local:8080:127.0.0.1 http://gugum.local:8080/api/health
```

`http://gugum.local:8080/api/collections` requires a bearer token and returns `401` when opened directly without one.

The platform owns `media.gugum.local` and its optional hostless LAN ingress. For Vite development, the platform CORS
configuration must contain the exact browser origin. If the workstation LAN address changes, update both the
platform MinIO CORS list and the backend's signed public endpoint together.

## Verification

```bash
kubectl get pods -n platform
kubectl get pods -n gugum
kubectl logs -n gugum deployment/gugum-backend
```

Verify login, Flyway migration, collection listing, signed direct upload, preview generation, viewing, download,
deletion, and restore. Platform service administration and database/object backups are intentionally absent from this
repository; use the canonical runbooks in `home-platform`.
