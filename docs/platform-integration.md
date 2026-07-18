# Home platform integration

Gugum consumes reusable infrastructure from the separate `home-platform` workspace. The platform repository is the
canonical source for Raspberry Pi configuration, K3s, persistent volumes and storage classes, shared MySQL/MinIO
workloads, the `platform` namespace, generic network policies, base provisioning images, and backup/restore runbooks.

Gugum owns its namespace labels, backend/frontend workloads, Flyway migrations, application Secrets, media object
lifecycle, and the Helm resources that consume the platform: its database/account, bucket, restricted MinIO user and
policy, and quota. Those provisioning hooks live in `k8s/chart/gugum/`, even though their Jobs run in the `platform`
namespace. The platform owns ingress routing and TLS Secret references. Gugum never mounts platform
storage directories and never receives platform administrator credentials.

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
| Browser object endpoint | `https://media.hehmde.com` |

The `gugum` namespace must contain `gugum-platform-secret` with `MYSQL_USERNAME`, `MYSQL_PASSWORD`,
`MINIO_ACCESS_KEY`, and `MINIO_SECRET_KEY`. These are restricted application credentials supplied for Gugum's
provisioning flow.

The platform ingress strips the `/gugum` prefix before forwarding to the `gugum-frontend` Service. That service
serves the SPA and proxies browser-facing `/api/*` requests to the cluster-internal `gugum-backend` Service.

After restricted Secrets have been supplied through the approved secret-management process, deploy Gugum with its Helm chart. By default, the chart's idempotent pre-install/pre-upgrade hooks provision the database/account and MinIO bucket, policy, user, and quota in `platform`:

```bash
kubectl apply -k ../home-platform/k8s/base
helm upgrade --install gugum ./k8s/chart/gugum --namespace gugum --create-namespace --wait --timeout 10m
kubectl apply -k ../home-platform/k8s/ingress
```

Use `--set platformResources.enabled=false` only when those platform resources are provisioned by a separate approved workflow. All image, endpoint, probe, resource, scheduling, Secret-reference, database, bucket, quota, and namespace settings are configurable in `k8s/chart/gugum/values.yaml`; secret values themselves remain outside Helm values.

The chart's provisioning hooks in `platform` reference `platform-mysql-admin`, `platform-minio-admin`, and the restricted
`gugum-platform-provisioning` Secret there. The platform ingress references `hehmde-com-tls` in `gugum` and
`media-hehmde-com-tls` in `platform`; its certificate-management process must provide those Secrets. Actual secret
values are deliberately absent from this repository. See [the Kubernetes guide](../k8s/README.md) for the
first-deployment bootstrap and Job completion checks.

Docker Compose remains an isolated local-development stack and deliberately does not consume the shared production
platform.
