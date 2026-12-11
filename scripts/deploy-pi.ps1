<#
.SYNOPSIS
Deploys a published Gugum image release to the Raspberry Pi K3s cluster.
.EXAMPLE
.\scripts\deploy-pi.ps1 -ReleaseManifest .\release.json
#>
[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)]
    [ValidateNotNullOrEmpty()]
    [string]$ReleaseManifest,

    [string]$Kubeconfig = (Join-Path $env:USERPROFILE '.kube\home-platform.yaml'),
    [string]$Namespace = 'gugum',
    [string]$ReleaseName = 'gugum',
    [string]$ValuesFile,
    [string]$PlatformChart = 'oci://ghcr.io/hehmde-lab/home-platform/charts/application'
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

function Invoke-ExternalCommand {
    param([string]$Command, [string[]]$Arguments)
    & $Command @Arguments
    if ($LASTEXITCODE -ne 0) {
        throw "Command failed ($LASTEXITCODE): $Command $($Arguments -join ' ')"
    }
}

foreach ($command in 'helm', 'kubectl') {
    if (-not (Get-Command $command -ErrorAction SilentlyContinue)) {
        throw "Required command was not found on PATH: $command"
    }
}
if (-not (Test-Path -LiteralPath $Kubeconfig -PathType Leaf)) {
    throw "Kubeconfig was not found: $Kubeconfig. Pass -Kubeconfig with the correct path."
}
if ($PlatformChart -notlike 'oci://*' -and -not (Test-Path -LiteralPath (Join-Path $PlatformChart 'Chart.yaml') -PathType Leaf)) {
    throw "Shared application chart not found: $PlatformChart. Pass -PlatformChart with the correct path."
}
if (-not (Test-Path -LiteralPath $ReleaseManifest -PathType Leaf)) {
    throw "Release manifest was not found: $ReleaseManifest"
}
if ($ValuesFile -and -not (Test-Path -LiteralPath $ValuesFile -PathType Leaf)) {
    throw "Values override was not found: $ValuesFile"
}

$manifest = Get-Content -LiteralPath $ReleaseManifest -Raw | ConvertFrom-Json
if ($manifest.schemaVersion -ne 1 -or $manifest.source.repository -ne 'hehmde-lab/gugum' -or
    $manifest.source.sha -notmatch '^[0-9a-f]{40}$' -or $manifest.release -notmatch '^run-[0-9]+-[0-9]+$') {
    throw 'Invalid Gugum release manifest metadata.'
}
foreach ($component in 'backend', 'frontend') {
    $image = $manifest.components.$component
    if ($image.repository -cne "ghcr.io/hehmde-lab/gugum/$component" -or
        $image.digest -cnotmatch '^sha256:[0-9a-f]{64}$') {
        throw "Invalid image repository or digest for $component in release manifest."
    }
}

$chartVersion = $null
if ($PlatformChart -like 'oci://*') {
    $chartMetadata = & helm show chart $PlatformChart
    if ($LASTEXITCODE -ne 0) {
        throw 'Cannot access the application chart. Authenticate the local Helm client to GHCR and check package access.'
    }
    $versionLine = @($chartMetadata | Where-Object { $_ -match '^version:\s*' } | Select-Object -First 1)
    if ($versionLine.Count -ne 1 -or $versionLine[0] -notmatch '^version:\s*["'']?(0\.[1-9][0-9]*\.[1-9][0-9]*)["'']?\s*$') {
        throw 'Published application chart has an invalid workflow version.'
    }
    $chartVersion = $Matches[1]
    Write-Host "Using application chart version $chartVersion."
}

$repositoryRoot = Split-Path -Parent $PSScriptRoot
Write-Host "Deploying Gugum release $($manifest.release) from $($manifest.source.sha)..."
$helmArguments = @(
    '--kubeconfig', $Kubeconfig,
    'upgrade', '--install', $ReleaseName, $PlatformChart,
    '--namespace', $Namespace, '--create-namespace',
    '--values', (Join-Path $repositoryRoot 'platform-values.yaml')
)
if ($chartVersion) { $helmArguments += @('--version', $chartVersion) }
if ($ValuesFile) { $helmArguments += @('--values', $ValuesFile) }
$helmArguments += @(
    '--set-string', "infrastructure.namespace=$Namespace",
    '--set-string', "components.backend.image.repository=$($manifest.components.backend.repository)",
    '--set-string', "components.frontend.image.repository=$($manifest.components.frontend.repository)",
    '--set-string', "components.backend.image.digest=$($manifest.components.backend.digest)",
    '--set-string', "components.frontend.image.digest=$($manifest.components.frontend.digest)",
    '--wait', '--wait-for-jobs', '--timeout', '10m'
)
Invoke-ExternalCommand helm $helmArguments

foreach ($component in 'backend', 'frontend') {
    Invoke-ExternalCommand kubectl @('--kubeconfig', $Kubeconfig, 'rollout', 'status', "deployment/$ReleaseName-$component", '--namespace', $Namespace, '--timeout=300s')
}
Write-Host "Gugum release $($manifest.release) is deployed."
Invoke-ExternalCommand kubectl @('--kubeconfig', $Kubeconfig, 'get', 'deployment', "${ReleaseName}-backend", "${ReleaseName}-frontend", '--namespace', $Namespace, '-o', 'custom-columns=NAME:.metadata.name,IMAGE:.spec.template.spec.containers[0].image')
