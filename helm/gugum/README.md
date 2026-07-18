# Gugum Helm chart

This chart installs only the Gugum frontend and backend in the `gugum` namespace. The top-level
`home-platform` chart supplies the namespace, restricted credentials, non-secret platform contract, database/bucket
onboarding, and ingress. This chart does not create Secrets, provisioning Jobs, or platform resources.

## Install

Create the externally managed Secrets documented in [the Kubernetes guide](../../README.md) first, then install from the repository root:

```powershell
helm upgrade --install gugum .\helm\gugum --namespace gugum --create-namespace --wait --timeout 10m
```

For local Kind, build and load both images, then add the Kind override:

```powershell
helm upgrade --install gugum .\helm\gugum --namespace gugum --create-namespace --values .\helm\gugum\values-kind.yaml --wait --timeout 10m
```

Install `home-platform` first so the contract ConfigMap and restricted credential Secret exist. Enable its ingress
after the Gugum Services are installed.

## Configuration

`values.yaml` is the complete supported configuration surface. Its most important groups are:

| Values path | Purpose |
| --- | --- |
| `application.backend.*` | Backend image, replica count, service, platform-contract/credential references, probes, resources, scheduling, and additional environment variables. |
| `application.frontend.*` | Frontend image, replica count, service, probes, resources, and scheduling. |
| `imagePullSecrets` | Registry credentials for both application workloads. |

Use a non-secret override file for each environment and pass it with `--values`; use `--set` for a one-off scalar input. Do not put passwords, access keys, JWT secrets, or TLS material in values files. The configured contract ConfigMap and restricted credential Secret must be created by the `home-platform` chart before the backend starts.
