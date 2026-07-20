# Gugum Helm chart

This chart installs only the Gugum frontend and backend in the `gugum` namespace. The top-level
`home-platform` chart supplies the namespace, restricted credentials, non-secret platform contract, database/bucket
onboarding, and ingress. This chart does not create Secrets, provisioning Jobs, or platform resources.

## Deploy a versioned release to the Raspberry Pi

`VERSION` is the shared image-release version for the frontend and backend. Change it intentionally before a new
deployment. `scripts/deploy-pi.ps1` builds both Linux ARM64 OCI archives with that immutable tag, copies them to the
Pi, imports them into K3s containerd, and upgrades Helm with exactly those tags. This prevents K3s from reusing a
cached `latest` image.

From the repository root, run:

```powershell
.\scripts\deploy-pi.ps1 -PiTarget <pi-user>@hehmde-pi.local
```

If the platform kubeconfig has a different path, pass it explicitly:

```powershell
.\scripts\deploy-pi.ps1 -PiTarget <pi-user>@hehmde-pi.local -Kubeconfig C:\path\to\home-platform.yaml
```

The script requires Docker Desktop with Buildx, OpenSSH `scp`/`ssh`, Helm, and kubectl. On its first run it creates a
dedicated unencrypted deployment key at `~/.ssh/gugum-deploy` and uses your existing SSH authentication once to add
its public key to the Pi account. That can be a password or an existing SSH key, depending on the Pi configuration.
Later `ssh` and `scp` commands use the deployment key non-interactively; no password is stored or passed on a command
line. Pass `-SshKeyPath` to use a different already-authorized key. It waits for both rollouts and prints the image
tags actually configured on the deployments. OCI archives are kept only locally in the ignored
`.deploy-artifacts/` directory; successfully imported Pi copies are removed.

## Install

After `home-platform` has created the Gugum namespace, restricted platform Secret, and ConfigMap, create the
Gugum-owned application Secret yourself and install from the repository root:

```powershell
$jwtSecret = Read-Host 'JWT signing secret (at least 32 characters)' -AsSecureString
$ownerEmail = Read-Host 'First owner email'
$ownerPassword = Read-Host 'First owner password (at least 12 characters)' -AsSecureString

function ConvertTo-Plaintext([Security.SecureString] $value) {
  $ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($value)
  try { [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr) }
  finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr) }
}

$jwtSecretText = ConvertTo-Plaintext $jwtSecret
$ownerPasswordText = ConvertTo-Plaintext $ownerPassword
if ($jwtSecretText.Length -lt 32) { throw 'JWT signing secret must contain at least 32 characters.' }
if ($ownerPasswordText.Length -lt 12) { throw 'First owner password must contain at least 12 characters.' }

kubectl --kubeconfig $platformKubeconfig create secret generic gugum-backend-secret -n gugum --from-literal=GUGUM_JWT_SECRET=$jwtSecretText --from-literal=GUGUM_BOOTSTRAP_OWNER_EMAIL=$ownerEmail --from-literal=GUGUM_BOOTSTRAP_OWNER_PASSWORD=$ownerPasswordText --dry-run=client -o yaml | kubectl --kubeconfig $platformKubeconfig apply -f -
Remove-Variable jwtSecret,jwtSecretText,ownerEmail,ownerPassword,ownerPasswordText
```

The prompts do not echo values or add them to PowerShell history. They are briefly passed to `kubectl` in local
process memory. The owner is created only when that email does not already exist, so changing this Secret later does
not reset an existing owner's password.

```powershell
helm upgrade --install gugum .\helm\gugum --namespace gugum --create-namespace --wait --timeout 10m
```

If an earlier install left Pods in `ImagePullBackOff`, importing the matching images above is sufficient; restart the
workloads to retry immediately:

```powershell
kubectl --kubeconfig $platformKubeconfig rollout restart deployment/gugum-backend -n gugum
kubectl --kubeconfig $platformKubeconfig rollout restart deployment/gugum-frontend -n gugum
kubectl --kubeconfig $platformKubeconfig rollout status deployment/gugum-backend -n gugum --timeout=300s
kubectl --kubeconfig $platformKubeconfig rollout status deployment/gugum-frontend -n gugum --timeout=300s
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
