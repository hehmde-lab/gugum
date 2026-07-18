# Gugum Helm chart

This chart installs the Gugum frontend and backend in the `gugum` namespace and, by default, uses idempotent Helm hooks to generate one restricted Gugum credential set, provision the matching MySQL and MinIO users through the shared platform administrator credentials, and create the restricted MinIO bucket. It does not create platform administrator, backend bootstrap, TLS, or platform ingress resources.

## Install

Create the externally managed Secrets documented in [the Kubernetes guide](../../README.md) first, then install from the repository root:

```powershell
helm upgrade --install gugum .\k8s\chart\gugum --namespace gugum --create-namespace --wait --timeout 10m
```

For local Kind, build and load both images, then add the Kind override:

```powershell
helm upgrade --install gugum .\k8s\chart\gugum --namespace gugum --create-namespace --values .\k8s\chart\gugum\values-kind.yaml --wait --timeout 10m
```

The hooks need the platform MySQL and MinIO workloads and their administrator/provisioning Secrets to exist. The platform ingress is still installed from the `home-platform` workspace after Helm has provisioned the Gugum services.

## Configuration

`values.yaml` is the complete supported configuration surface. Its most important groups are:

| Values path | Purpose |
| --- | --- |
| `namespace.*` | Gugum namespace creation and the client-access labels required by the platform. |
| `platformResources.*` | Whether provisioning hooks run; platform namespace; MySQL/MinIO hosts, images, database, bucket, quota, shared administrator Secret references, and application-credential generation. |
| `application.backend.*` | Backend image, replica count, service, database/media endpoints, Secret references, probes, resources, scheduling, and additional environment variables. |
| `application.frontend.*` | Frontend image, replica count, service, probes, resources, and scheduling. |
| `imagePullSecrets` | Registry credentials for both application workloads. |

Use a non-secret override file for each environment and pass it with `--values`; use `--set` for a one-off scalar input. Do not put passwords, access keys, JWT secrets, or TLS material in values files. The generated Secret name must match the backend database and media Secret references. If `platformResources.applicationCredentials.enabled=false`, create `gugum-platform-secret` through your secret-management process before installing the backend.

For a deployment where platform provisioning is managed separately:

```powershell
helm upgrade --install gugum .\k8s\chart\gugum --namespace gugum --create-namespace --set platformResources.enabled=false
```

## Migration from the duplicate provisioning Secret

An existing `gugum-platform-secret` is preserved and becomes the single application credential source on the next chart upgrade. After a successful upgrade and backend rollout, deployments that no longer use the legacy Kustomize manifests can remove the obsolete `platform/gugum-platform-provisioning` Secret through their approved secret-management process.
