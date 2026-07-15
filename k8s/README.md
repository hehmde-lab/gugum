# Kubernetes local run guide

Gugum stores MySQL data and MinIO media in separate, persistent node-local volumes. Mount a PC directory into the Kind node for local testing, or persistent USB SSD/HDD storage on the Raspberry Pi. MySQL owns its database directory and MinIO is the only process that may read or write its media directory.

## Prerequisites

- Docker
- kind
- kubectl

## Local Kind setup with PC-backed database and media storage

Kind nodes are Docker containers, so the PC database/media directories and local host ports must be mapped when the cluster is created. This cannot be added to an existing Kind cluster. The provided configuration maps host ports 8080/8443 to the ingress controller's 80/443 ports, avoiding a common conflict with Docker Desktop or other local services on port 80.

1. Create the storage directories:
   `New-Item -ItemType Directory -Force .\local-storage\mysql, .\local-storage\minio`
2. Copy [the Kind configuration example](../kind/kind-config.local.example.yaml) to `kind/kind-config.local.yaml`, then replace both placeholder `hostPath` values with this repository's absolute `local-storage/mysql` and `local-storage/minio` paths, such as `C:/prog/gugum/gugum/local-storage/mysql` and `C:/prog/gugum/gugum/local-storage/minio`.
3. In Docker Desktop, ensure the drive containing that directory is enabled under **Settings → Resources → File Sharing**.
4. Create a new cluster:
   `kind create cluster --name gugum --config kind/kind-config.local.yaml`
5. Label the Kind node that owns the mounted directories:
   `kubectl label node gugum-control-plane gugum.io/mysql-storage=true gugum.io/media-storage=true`
6. Install the NGINX ingress controller for Kind:
   `kubectl apply -f https://raw.githubusercontent.com/kubernetes/ingress-nginx/controller-v1.15.1/deploy/static/provider/kind/deploy.yaml`
7. Wait for its controller pod to be ready:
   `kubectl wait --namespace ingress-nginx --for=condition=ready pod --selector=app.kubernetes.io/component=controller --timeout=300s`

The local MySQL data and MinIO media then remain in `local-storage/mysql` and `local-storage/minio` across pod and cluster restarts, and even after recreating the Kind cluster. Both directories are ignored by Git. `Retain` prevents Kubernetes from automatically deleting either volume's contents if its PVC is removed; it is not a replacement for backups.

## Safe MySQL backup and restore

On Windows, do not pipe `mysqldump` output through PowerShell directly into `mysql`: PowerShell can change the SQL file's encoding and replace Ukrainian characters. Create the dump inside the MySQL pod and use `kubectl cp`, which preserves its bytes exactly.

```powershell
$pod = kubectl get pod -n gugum -l app=gugum-mysql -o jsonpath='{.items[0].metadata.name}'
kubectl exec -n gugum pod/$pod -- sh -c 'mysqldump -uroot -p"$MYSQL_ROOT_PASSWORD" --databases family_service --single-transaction --routines --events > /tmp/family_service.sql'
kubectl cp "gugum/${pod}:/tmp/family_service.sql" .\family_service.sql -c mysql
```

To restore, pause the backend to prevent concurrent writes, copy the SQL file directly into the MySQL pod, import it there, then start the backend again:

```powershell
$pod = kubectl get pod -n gugum -l app=gugum-mysql -o jsonpath='{.items[0].metadata.name}'
kubectl scale -n gugum deployment/gugum-backend --replicas=0
kubectl cp .\family_service.sql "gugum/${pod}:/tmp/family_service.sql" -c mysql
kubectl exec -n gugum pod/$pod -- sh -c 'mysql -uroot -p"$MYSQL_ROOT_PASSWORD" < /tmp/family_service.sql'
kubectl scale -n gugum deployment/gugum-backend --replicas=1
kubectl rollout status -n gugum deployment/gugum-backend --timeout=180s
```

## Secrets and deployment

1. Create the namespace:
   `kubectl apply -f k8s/namespace.yaml`
2. Create the Gugum application secret. Do not commit its real values:
   `kubectl create secret generic gugum-backend-secret -n gugum --from-literal=GUGUM_JWT_SECRET='<at least 32 random characters>' --from-literal=GUGUM_BOOTSTRAP_OWNER_EMAIL='owner@example.com' --from-literal=GUGUM_BOOTSTRAP_OWNER_PASSWORD='<at least 12 characters>'`
3. Create the MinIO root secret. These credentials administer MinIO; the application will later receive a restricted S3 account instead:
   `kubectl create secret generic gugum-minio-secret -n gugum --from-literal=MINIO_ROOT_USER='gugum-admin' --from-literal=MINIO_ROOT_PASSWORD='<long random password>'`
4. Build and load the backend image:
   `docker build -t gugum-backend:latest backend`
   `kind load docker-image gugum-backend:latest --name gugum`
5. Apply the manifests:
   `kubectl apply -f k8s/`
6. Configure browser-facing MinIO URLs for the local Kind cluster and add its IP-address ingress route:
   `kubectl -n gugum set env deployment/gugum-backend GUGUM_MEDIA_PUBLIC_ENDPOINT=http://192.168.50.138:8080`
   `kubectl apply -f k8s/local/local-minio-ingress.yaml`
   The checked-in MinIO CORS allowlist includes the matching Vite origin, `http://192.168.50.138:5173`. If the PC address changes, update `MINIO_API_CORS_ALLOW_ORIGIN` in `k8s/minio-deployment.yaml` to the exact browser origin and re-apply that manifest.
7. Check the workloads:
   `kubectl get pods -n gugum`

The `gugum-minio-create-media-bucket` Job creates the private `gugum-media` bucket. Check it with:

`kubectl logs -n gugum job/gugum-minio-create-media-bucket`

Use the MinIO console locally through a port-forward:

`kubectl port-forward service/gugum-minio 9001:9001 -n gugum`

Then visit `http://localhost:9001`. The S3 API remains internal at `http://gugum-minio.gugum.svc.cluster.local:9000`.

## Raspberry Pi deployment

Attach persistent USB 3 SSD/HDD storage and mount it at `/var/lib/gugum/mysql` and `/var/lib/gugum/minio` before deploying the manifests. Use separate directories; do not place MySQL files inside the MinIO directory. Then label the Pi node:

`kubectl label node <pi-node-name> gugum.io/mysql-storage=true gugum.io/media-storage=true`

The `gugum-mysql-data` PersistentVolume requests 5 GiB and `gugum-minio-data` requests 100 GiB; change the matching PV and PVC values in `mysql-storage.yaml` and `minio-storage.yaml` to match the intended allocation. Both use `Retain`, so deleting a claim does not delete its underlying files. Back up MySQL with consistent logical or physical database backups and back up MinIO media separately.

## Accessing the backend

For browser access, add `127.0.0.1 gugum.local` to the hosts file and use:

`curl --resolve gugum.local:8080:127.0.0.1 http://gugum.local:8080/api/health`

Use `http://gugum.local:8080/api/collections` (without Markdown link syntax). This endpoint requires a bearer token, so a direct browser visit returns `401 Unauthorized` after ingress is working. Memory endpoints are nested under `/api/collections/{collectionId}/memories`.

For local Kind, set `GUGUM_MEDIA_PUBLIC_ENDPOINT` to the browser-reachable IP address `http://192.168.50.138:8080` with the command above. The additional hostless local ingress routes that address directly to MinIO, so browser uploads and downloads work without a `media.gugum.local` hosts-file entry. The MinIO bucket remains private; each request still needs a signed URL. Re-run the `set env` command after applying the base manifest again, because the base deployment deliberately restores its non-local endpoint.

For a non-local deployment, apply the base manifests and set `GUGUM_MEDIA_PUBLIC_ENDPOINT` in `k8s/backend-deployment.yaml` to the cluster's browser-reachable MinIO ingress hostname. The base value, `http://media.gugum.local:8080`, is the provided cluster entry point.

For Vite development, MinIO permits `http://localhost:5173` and the documented local-LAN origin `http://192.168.50.138:5173`. If the frontend is later served through Gugum ingress, it uses `http://gugum.local:8080` instead.
