# Kubernetes local run guide

Gugum runs MinIO as a single-node object store. Its `/data` directory is a persistent node-local volume: mount a USB SSD/HDD at that location on the Raspberry Pi, and mount a PC directory into the Kind node for local testing. MinIO is the only process that may read or write the files in that directory.

## Prerequisites

- Docker
- kind
- kubectl

## Local Kind setup with PC-backed media storage

Kind nodes are Docker containers, so the PC media directory and local host ports must be mapped when the cluster is created. This cannot be added to an existing Kind cluster. The provided configuration maps host ports 8080/8443 to the ingress controller's 80/443 ports, avoiding a common conflict with Docker Desktop or other local services on port 80.

1. Create the storage directory:
   `New-Item -ItemType Directory -Force .\local-storage\minio`
2. Copy [the Kind configuration example](../kind/kind-config.local.example.yaml) to `kind/kind-config.local.yaml`, then replace its placeholder `hostPath` with this repository's absolute `local-storage/minio` path, such as `C:/prog/gugum/gugum/local-storage/minio`.
3. In Docker Desktop, ensure the drive containing that directory is enabled under **Settings → Resources → File Sharing**.
4. Create a new cluster:
   `kind create cluster --name gugum --config kind/kind-config.local.yaml`
5. Label the Kind node that owns the mounted directory:
   `kubectl label node gugum-control-plane gugum.io/media-storage=true`
6. Install the NGINX ingress controller for Kind:
   `kubectl apply -f https://raw.githubusercontent.com/kubernetes/ingress-nginx/controller-v1.15.1/deploy/static/provider/kind/deploy.yaml`
7. Wait for its controller pod to be ready:
   `kubectl wait --namespace ingress-nginx --for=condition=ready pod --selector=app.kubernetes.io/component=controller --timeout=300s`

The local MinIO data then remains in `local-storage/minio` across pod and cluster restarts. It is ignored by Git.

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
6. Check the workloads:
   `kubectl get pods -n gugum`

The `gugum-minio-create-media-bucket` Job creates the private `gugum-media` bucket. Check it with:

`kubectl logs -n gugum job/gugum-minio-create-media-bucket`

Use the MinIO console locally through a port-forward:

`kubectl port-forward service/gugum-minio 9001:9001 -n gugum`

Then visit `http://localhost:9001`. The S3 API remains internal at `http://gugum-minio.gugum.svc.cluster.local:9000`.

## Raspberry Pi deployment

Attach a USB 3 SSD/HDD and mount it persistently on the Pi at `/var/lib/gugum/minio` before deploying the manifests. Then label the Pi node:

`kubectl label node <pi-node-name> gugum.io/media-storage=true`

The `gugum-minio-data` PersistentVolume has a 100 GiB requested capacity; change both values in `minio-storage.yaml` to match the intended disk allocation. It uses `Retain`, so deleting the claim does not delete media files. Back up this disk separately from MySQL.

## Accessing the backend

For browser access, add `127.0.0.1 gugum.local` and `127.0.0.1 media.gugum.local` to the hosts file and use:

`curl --resolve gugum.local:8080:127.0.0.1 http://gugum.local:8080/api/health`

Use `http://gugum.local:8080/api/collections` (without Markdown link syntax). This endpoint requires a bearer token, so a direct browser visit returns `401 Unauthorized` after ingress is working. Memory endpoints are nested under `/api/collections/{collectionId}/memories`.

The API issues signed media URLs on `http://media.gugum.local:8080`; this host is intentionally separate so browser uploads go directly to MinIO while media stays private.

For Vite development, MinIO also permits the frontend origin `http://localhost:5173`. If the frontend is later served through Gugum ingress, it uses `http://gugum.local:8080` instead.
