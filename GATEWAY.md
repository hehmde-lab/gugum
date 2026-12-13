# Gugum gateway configuration

`platform-values.yaml` is Gugum's application infrastructure configuration. The
application chart generates its Authentik registration and routes from this file.
The shared platform owns Authentik, the Tailscale gateway, and the registration and
routing guards. The current platform supports one application registration slot.
Only a trusted platform administrator may install or update these releases.

Before installing Gugum, prepare the shared platform as described in Home Platform's
`helm/home-platform/AUTHORIZATION.md`: enable and verify the registration guard, then
enable its slot, wait for the Authentik worker rollout, and enable
`identity.authentik.reconciler.enabled`. Provision the scoped non-superuser Authentik
API token as Secret `platform/platform-authentik-reconciler` with key `token`. The
administrator must establish complete policy-binding visibility and the shared
outpost exclusive-writer lock agreement described in that guide. Create the `gugum`
namespace and the required namespace-local registry and provisioning Secrets. Review
any migration from old platform-owned application resources separately.

Use the reviewed application chart and image digests for both operations below. The
first installs registration and guards with routes disabled; its post-upgrade Job
waits for the exact blueprint, checks its policy, and adds the provider to the shared
outpost without replacing existing providers. The second checks protected evidence
from that completed Helm revision and enables routes. Replace the placeholders with
the reviewed chart path, origin, and image digests. No credential belongs in values
or command arguments.

```powershell
$k = Join-Path $env:USERPROFILE '.kube/home-platform.yaml'
$chart = 'C:\prog\home-platform\helm\application' # reviewed chart checkout
$origin = 'https://<actual-tailnet-host>.ts.net'
$backendDigest = 'sha256:<reviewed-backend-digest>'
$frontendDigest = 'sha256:<reviewed-frontend-digest>'
$common = @(
  '--kubeconfig', $k, '--kube-context', 'default', '--namespace', 'gugum',
  '--reset-then-reuse-values', '-f', '.\platform-values.yaml',
  '--set-string', "applicationConfig.data.GUGUM_PUBLIC_ORIGIN=$origin",
  '--set-string', "applicationConfig.data.GUGUM_LOGOUT_URL=$origin/outpost.goauthentik.io/sign_out",
  '--set-string', "applicationConfig.data.GUGUM_MEDIA_PUBLIC_ENDPOINTS=$origin",
  '--set-string', "components.backend.image.digest=$backendDigest",
  '--set-string', "components.frontend.image.digest=$frontendDigest",
  '--wait', '--wait-for-jobs', '--timeout', '10m'
)
helm upgrade --install gugum $chart @common --set gateway.routes.enabled=false
if ($LASTEXITCODE -ne 0) { throw 'Registration or verification failed; inspect the release before continuing.' }
# Verify membership, MFA, recovery, and the shared writer agreement before activation.
helm upgrade --install gugum $chart @common --set gateway.routes.enabled=true --set gateway.policyConfigured=true
if ($LASTEXITCODE -ne 0) { throw 'Route activation failed; inspect the release before continuing.' }
```

For a routine update of an already active release with an unchanged registration,
use the second operation with the new reviewed image digests; repeating the first
operation would disable its routes. The hook refreshes verification evidence for
the new revision.

Evidence is point-in-time and does not detect later changes by uncooperative Authentik
writers. A later failed verification does not remove already active routes. Skipping
hooks, a failed Helm revision or rollback can make evidence stale; the shared guide
describes how an administrator can inspect and rerun the saved verification hook
after resolving any retained lock. A changed blueprint requires a deliberate staged
transition. Verify allowed and denied sign-ins, forged headers, actual network
enforcement, and signed-media traffic after activation. The isolated rehearsal covered
the real chart and Authentik Job with test gateway resources; it did not verify real
Traefik enforcement, application images, provisioning, or production traffic.
