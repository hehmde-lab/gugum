# Home platform integration

Gugum consumes shared infrastructure from the separate `home-platform` workspace. The platform repository is the
canonical source for Raspberry Pi configuration, K3s, persistent volumes, shared MySQL/MinIO workloads, ingress,
provisioning, and backup runbooks.

Gugum owns only its namespace, backend/frontend workloads, Flyway migrations, application Secrets, and media object
lifecycle. It never mounts platform storage directories and never receives platform administrator credentials.

## Required platform contract

| Resource | Value |
| --- | --- |
| MySQL database | `family_service` |
| MySQL account | `gugum_app` |
| MySQL endpoint | `mysql.platform.svc.cluster.local:3306` |
| MinIO bucket | `gugum-media` |
| MinIO endpoint | `http://minio.platform.svc.cluster.local:9000` |
| Browser object endpoint | `http://media.gugum.local:8080` for the local Kind profile |

The `gugum` namespace must contain `gugum-platform-secret` with `MYSQL_USERNAME`, `MYSQL_PASSWORD`,
`MINIO_ACCESS_KEY`, and `MINIO_SECRET_KEY`. These are restricted application credentials created during the
platform's Gugum provisioning flow.

Deployment order is platform base, Gugum platform provisioning, Gugum Secrets, then the manifests in `k8s/`. The
canonical commands and bucket/database policies live in `home-platform/docs/applications/gugum.md` and
`home-platform/k8s/README.md`.

Docker Compose remains an isolated local-development stack and deliberately does not consume the shared production
platform.
