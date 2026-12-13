# Gugum gateway configuration

`platform-values.yaml` is consumed by the shared application chart. It declares
Gugum's component routes and registration; no separate gateway values file or
gateway transformation is needed. The platform chart continues to own the shared
Tailscale gateway, Authentik service, cluster-wide routing guard and registration-slot
guard. A trusted platform administrator must install both releases.

The current shared gateway supports one application registration slot. A second
release cannot adopt the occupied slot. The registration ConfigMap is created in the
platform namespace and only platform administrators may create, update or delete it.
The application chart creates a generated, fixed-schema Authentik blueprint, not an
arbitrary blueprint supplied by an application workload.

## Operator entry point

With Python 3.12 or newer, PyYAML, Git, Helm and kubectl installed, the shared platform
provides a resumable command. First create the `gugum` namespace and its
`ghcr-pull` Secret, and independently prepare any required platform-namespace pull
Secret and administrator identity. Review a published image manifest and set its
digests, the actual origin, and the full Git commit of the reviewed Home Platform
charts in the variables below. The values file remains the sole application
infrastructure file; these command-line overrides are non-secret deployment inputs.

```powershell
$platform = 'C:\prog\home-platform'
$k = Join-Path $env:USERPROFILE '.kube/home-platform.yaml'
$chartCommit = '<full-reviewed-home-platform-commit>'
$origin = 'https://<actual-tailnet-host>.ts.net'
$backendDigest = 'sha256:<reviewed-backend-digest>'
$frontendDigest = 'sha256:<reviewed-frontend-digest>'
$authentikTokenFile = '<path-to-private-scoped-api-token-file>'
python "$platform/scripts/application-gateway-deploy.py" `
  --chart-repo $platform --chart-commit $chartCommit --kubeconfig $k --context default `
  --release gugum --namespace gugum --values .\platform-values.yaml --origin $origin `
  --image-digest "backend=$backendDigest" --image-digest "frontend=$frontendDigest" `
  --authentik-token-file $authentikTokenFile --acknowledge-exclusive-writer `
  --confirm-complete-policy-visibility `
  --config "GUGUM_LOGOUT_URL=$origin/outpost.goauthentik.io/sign_out" `
  --config "GUGUM_MEDIA_PUBLIC_ENDPOINTS=$origin"
```

The command prepares the guard and slot in separate Helm operations when needed,
installs with routes disabled, waits for the exact Authentik blueprint and policy,
and adds the provider to the shared outpost while holding its writer lock. The
token permissions and exclusive-writer rule must be established first; see the
shared authorization guide. An administrator must still configure and verify user
membership, MFA and recovery, and test allowed and denied access. For an already active release,
it preserves the existing acknowledgment; a blueprint change fails until the
operator performs a deliberate verified transition. The tool requires an already
bootstrapped shared platform and fails on old platform-owned application resources
instead of migrating them automatically. See the shared authorization guide for the
explicit gateway-enable and platform-chart-version options and failure limits.

## Staged setup

1. Inspect the existing protected application workloads and routes. Switching the
   platform to `authorization.applicationOwnedGateway=true` removes the legacy
   platform-owned application route and guard resources. For the current Pi, verify
   Gugum still has no application workloads. Other installations need a separately
   designed transition that preserves their guards. Set
   `authorization.applicationOwnedGatewayMigrationAcknowledged=true` only after this
   review. Enable `identity.authentik.applicationRegistrationGuardEnabled=true` and
   upgrade the platform. Confirm its `platform-protect-application-registration`
   ValidatingAdmissionPolicy and Deny binding are installed and restrict slot writes
   to platform administrators.
2. Confirm `platform-application-registration` does not already exist in the
   `platform` namespace; a preexisting slot is rejected on first mount. Enable
   `identity.authentik.applicationRegistrationSlotEnabled=true` and upgrade the platform
   again. The chart checks the installed guard before projecting the optional slot into
   the Authentik worker. Wait for the worker rollout. Existing inline or external
   application-blueprint values cannot be combined with the slot and must be cleared.
3. Install the application chart with `gateway.registration.enabled=true` and
   `gateway.routes.enabled=false`. Supply the actual HTTPS gateway origin as
   `applicationConfig.data.GUGUM_PUBLIC_ORIGIN` and matching logout/media origins,
   together with the reviewed image digests and required Secrets. The app release creates
   its platform-namespace registration ConfigMap and app-namespace guards; no public
   application routes are enabled yet. Helm lookup checks require an authenticated
   cluster connection; `helm template` alone cannot validate this stage.
4. As Authentik administrator, verify the blueprint imported, verify group bindings,
   add `gugum-forward-auth` to the shared embedded outpost **without removing other
   providers**, and check group membership and MFA. The chart does not reconcile the
   outpost. Optional ConfigMap projection and Authentik discovery are asynchronous;
   confirm actual import rather than assuming a timing bound.
5. Bind the explicit operator acknowledgment to the verified blueprint and then enable
   routes. For example, in PowerShell:

   ```powershell
   $k = Join-Path $env:USERPROFILE '.kube/home-platform.yaml'
   $registration = kubectl --kubeconfig $k -n platform get configmap platform-application-registration -o json | ConvertFrom-Json
   if ($LASTEXITCODE -ne 0) { throw 'Cannot read registration' }
   $bytes = [Text.Encoding]::UTF8.GetBytes($registration.data.'application.yaml')
   $sha = [Security.Cryptography.SHA256]::Create()
   try { $ack = ([BitConverter]::ToString($sha.ComputeHash($bytes))).Replace('-', '').ToLowerInvariant() } finally { $sha.Dispose() }
   ```

   Upgrade the application release with its existing values preserved and explicit
   `--set gateway.routes.enabled=true --set gateway.policyConfigured=true
   --set-string gateway.acknowledgedBlueprintSha256=$ack`. The chart refuses activation
   if the live or desired blueprint differs from that acknowledgment, the worker is not
   fully updated, or required admission and Tailscale isolation guards are missing or
   altered. The supported app-owned route mode currently requires the shared Tailscale
   HTTPS gateway and its standard kube-system Traefik labels.

Test allowed and denied sign-ins, forged identity headers, network enforcement, and
real signed-media traffic after activation. NetworkPolicies are additive, and manifests
alone do not prove CNI enforcement. RBAC must reserve cluster admission-policy changes,
platform workloads and privileged identities to platform administrators. Manual
acknowledgment is not a live verification of Authentik's outpost or policy state.
