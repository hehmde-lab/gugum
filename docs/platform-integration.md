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
| Browser object endpoint | `https://media.hehmde.com` |

The `home-platform` chart creates `gugum/gugum-platform-secret` when it is absent, with `MYSQL_USERNAME`,
`MYSQL_PASSWORD`, and a MinIO key pair. It also creates `gugum/gugum-platform-contract`, containing the non-secret
database and media endpoint configuration consumed by the Gugum backend. Its provisioning Jobs use the shared platform
administrator Secrets plus narrowly scoped cross-namespace read access to the restricted application Secret.

The platform ingress strips the `/gugum` prefix before forwarding to the `gugum-frontend` Service. That service
serves the SPA and proxies browser-facing `/api/*` requests to the cluster-internal `gugum-backend` Service.

After platform administrator and Gugum application/TLS Secrets have been supplied, build and import the ARM64 Gugum
workload images into the Pi before installing the application chart. The full commands are in
[`helm/gugum/README.md`](../helm/gugum/README.md). The top-level platform chart creates the Gugum namespace, platform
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
