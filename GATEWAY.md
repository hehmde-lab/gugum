# Deploy Gugum behind the shared gateway

Use this procedure with [Gugum's values](platform-values.yaml), a reviewed image release and the [platform authorization guide](https://github.com/hehmde-lab/home-platform/blob/main/helm/home-platform/AUTHORIZATION.md). Only a trusted platform administrator should perform these operations.

**Already serving traffic?** For unchanged registration, go to [routine updates](#routine-updates). Repeating the registration stage closes routes. A release that still owns application resources in the platform chart needs a [separate migration](https://github.com/hehmde-lab/agent-team/blob/main/docs/platform-contract.md#changing-or-removing-a-release).

## Prepare the platform

- Complete the [Debian setup](https://github.com/hehmde-lab/agent-team/blob/main/docs/home-platform/runbooks/debian-bootstrap.md) and [isolate Traefik](https://github.com/hehmde-lab/agent-team/blob/main/docs/home-platform/runbooks/tailscale-access.md). Keep the shared ingress unpublished during first setup. Confirm the protected registration slot is free.
- Enable the platform registration guard, verify enforcement, then enable the slot in a separate upgrade. Wait for the Authentik worker to mount it. Check the immutable administrator UID against the intended account. The generated reconciler Secret alone does not enable reconciliation.
- Create the `gugum` namespace and supply its `ghcr-pull` Secret. Check `platform/ghcr-pull` separately. Let the application provisioner create `gugum-platform-secret` for fresh data. For existing data, verify the original credentials and backups first.
- Restrict backend and frontend access independently while routes are closed. Gateway NetworkPolicies appear on activation. A caller reaching the platform-profile backend directly could supply identity headers.
- Use a trusted workstation with PowerShell 7, Helm and kubectl. Confirm the kubeconfig context. Use the same reviewed application chart checkout for each stage. If pulling a private chart first, authenticate that Helm client to GHCR and pull a specific package version.

## Prepare one release

Download `release.json` from a successful [publication](README.md#deploy-to-home-platform). Verify the source SHA, both image digests and scan reports. Run the following in the Gugum root with a sibling Home Platform checkout. Replace the example origin with the actual shared HTTPS origin, without a path, port or trailing slash.

```powershell
$k = Join-Path $HOME '.kube/home-platform.yaml'
kubectl --kubeconfig $k config current-context
$chart = (Resolve-Path '../home-platform/helm/application').Path
$origin = 'https://platform-gateway.example.ts.net'
$manifest = (Resolve-Path './release.json').Path
$inputs = @{
    ReleaseManifest = $manifest
    Kubeconfig = $k
    PlatformChart = $chart
}
```

The [deployment script](scripts/deploy-pi.ps1) validates the repository, release ID, source SHA format and both image references. It supplies the digests, waits for Helm Jobs and rollouts and prints configured images. Without `-PlatformChart` it resolves the newest accessible private OCI chart on **each** invocation. Keep the reviewed local chart to avoid a version change between stages.

Use this helper in the same session. It passes temporary non-secret inputs to the script and leaves the repository's single deployment declaration unchanged.

```powershell
function Invoke-GugumRelease {
    param([bool]$Automatic, [bool]$Activate)
    if ($Activate -and -not $Automatic) { throw 'This procedure requires verified automatic reconciliation before activation.' }
    $override = [System.IO.Path]::GetTempFileName()
    try {
        @{
            applicationConfig = @{ data = @{
                GUGUM_PUBLIC_ORIGIN = $origin
                GUGUM_MEDIA_PUBLIC_ENDPOINTS = $origin
                GUGUM_LOGOUT_URL = "$origin/outpost.goauthentik.io/sign_out"
            }}
            gateway = @{
                automaticReconciliation = $Automatic
                policyConfigured = $Activate
                routes = @{ enabled = $Activate }
            }
        } | ConvertTo-Json -Depth 5 | Set-Content -Encoding utf8 $override
        & ./scripts/deploy-pi.ps1 @inputs -ValuesFile $override
    } finally {
        Remove-Item -LiteralPath $override
    }
}
```

Do not run the script with only the manifest. The repository contains an example host and defaults to closed routes.

## First registration

1. **New gateway only.** If the platform reconciler is off, run `Invoke-GugumRelease -Automatic $false -Activate $false`. This imports the registration with routes closed. Inspect the Authentik blueprint, assign its provider to the embedded outpost under the shared writer lock and check the application policy manually. Follow the platform guide to establish the protected app-owned portal and enable the platform reconciler. Keep publication off. If the protected gateway and reconciler already exist, start at step 2.
2. **Verify with routes closed.** Run `Invoke-GugumRelease -Automatic $true -Activate $false`. The hook checks the imported registration and policy, reconciles the outpost and records protected evidence. On failure, stop and inspect the failed revision and Job.
3. **Check access.** Confirm the exact HTTPS origin, provider assignment, `gugum-users` membership, intended `gugum-admins` and owner UID, MFA and recovery. Confirm that a signed-in nonmember is denied. Policy acknowledgment is an operator decision.
4. **Activate.** With the same inputs and no intervening release, run `Invoke-GugumRelease -Automatic $true -Activate $true`. The chart checks the immediately preceding revision, registration, guards, portal and isolation. Check access internally before publishing the shared ingress, then repeat the checks through Tailscale.

## Routine updates

With an unchanged registration and valid evidence, prepare the release and helper above. Run only `Invoke-GugumRelease -Automatic $true -Activate $true`. The hook refreshes evidence for the next release. A changed blueprint, stale evidence or reconciler format change requires a controlled transition with the platform operator.

## Verify and recover

```powershell
helm --kubeconfig $k -n gugum history gugum
kubectl --kubeconfig $k -n platform get jobs
kubectl --kubeconfig $k -n gugum get deployments,services,ingress,networkpolicies
```

- Check `/gugum` and `/gugum/api/auth/me` as a member and a nonmember. Check logout, rejected identity spoofing and denial of direct Pod or Service access.
- Test a real upload with CSRF protection and a known length. Check proxy buffering, body limits and idle timeouts for large files. The backend's 30-minute elapsed-time check runs between reads and cannot interrupt a stalled read.
- Check that signed `/media` reads work, unsigned requests fail, and expired links cannot be reused. Verify previews, ZIP streaming and restore from trash.
- If authorization fails, withdraw exposure and keep guards in place. A failed hook leaves previously active routes in place. Inspect the registration, evidence and writer lock before retrying. Follow the platform recovery procedure for a retained lock or failed revision. Reuse the prior image manifest only with compatible database, identity and chart state.
