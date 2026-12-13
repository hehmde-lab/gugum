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
