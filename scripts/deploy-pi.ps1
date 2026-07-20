<#
.SYNOPSIS
Builds and deploys one versioned Gugum release to the Raspberry Pi K3s node.

.EXAMPLE
.\scripts\deploy-pi.ps1 -PiTarget andri@hehmde-pi.local
#>
[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)]
    [ValidateNotNullOrEmpty()]
    [string]$PiTarget,

    [string]$Kubeconfig = (Join-Path $env:USERPROFILE '.kube\home-platform.yaml'),

    [string]$Namespace = 'gugum',

    [string]$ReleaseName = 'gugum',

    [ValidateNotNullOrEmpty()]
    [string]$RemoteDirectory = '/tmp/gugum-images'
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

function Invoke-ExternalCommand {
    param(
        [Parameter(Mandatory = $true)]
        [string]$Command,

        [Parameter(Mandatory = $true)]
        [string[]]$Arguments
    )

    & $Command @Arguments
    if ($LASTEXITCODE -ne 0) {
        throw "Command failed ($LASTEXITCODE): $Command $($Arguments -join ' ')"
    }
}

$repositoryRoot = Split-Path -Parent $PSScriptRoot
$versionFile = Join-Path $repositoryRoot 'VERSION'
if (-not (Test-Path -LiteralPath $versionFile)) {
    throw "Version file was not found: $versionFile"
}

$version = (Get-Content -LiteralPath $versionFile -Raw).Trim()
if ($version -notmatch '^[0-9]+\.[0-9]+\.[0-9]+(?:-[0-9A-Za-z][0-9A-Za-z.-]*)?$') {
    throw "VERSION must be a Docker-compatible semantic version such as 0.1.1 or 0.1.1-rc.1; found '$version'."
}

foreach ($command in 'docker', 'scp', 'ssh', 'helm', 'kubectl') {
    if (-not (Get-Command $command -ErrorAction SilentlyContinue)) {
        throw "Required command was not found on PATH: $command"
    }
}
if (-not (Test-Path -LiteralPath $Kubeconfig)) {
    throw "Kubeconfig was not found: $Kubeconfig. Pass -Kubeconfig with the correct path."
}

$backendImage = "gugum-backend:$version"
$frontendImage = "gugum-frontend:$version"
$artifactsDirectory = Join-Path $repositoryRoot '.deploy-artifacts'
$backendArchive = Join-Path $artifactsDirectory "gugum-backend-$version-arm64.tar"
$frontendArchive = Join-Path $artifactsDirectory "gugum-frontend-$version-arm64.tar"
$chartDirectory = Join-Path $repositoryRoot 'helm\gugum'
$sshControlPath = Join-Path $env:TEMP "gugum-ssh-$PID"
$sshConnectionOptions = @(
    '-o', 'ControlMaster=auto',
    '-o', 'ControlPersist=10m',
    '-o', "ControlPath=$sshControlPath"
)

New-Item -ItemType Directory -Path $artifactsDirectory -Force | Out-Null

Write-Host "Building Gugum $version for linux/arm64..."
Push-Location $repositoryRoot
try {
    Invoke-ExternalCommand docker @(
        'buildx', 'build', '--platform', 'linux/arm64', '--tag', $backendImage,
        '--output', "type=oci,dest=$backendArchive", 'backend'
    )
    Invoke-ExternalCommand docker @(
        'buildx', 'build', '--platform', 'linux/arm64', '--tag', $frontendImage,
        '--output', "type=oci,dest=$frontendArchive", 'frontend'
    )
}
finally {
    Pop-Location
}

Write-Host "Opening one SSH connection to $PiTarget (enter the password once if prompted)..."
$sshMasterStarted = $false
try {
    Invoke-ExternalCommand ssh @($sshConnectionOptions + @('-MNf', $PiTarget))
    $sshMasterStarted = $true

    Write-Host "Copying Gugum $version archives to the Pi..."
    Invoke-ExternalCommand ssh @($sshConnectionOptions + @($PiTarget, "mkdir -p '$RemoteDirectory'"))
    Invoke-ExternalCommand scp @($sshConnectionOptions + @($backendArchive, $frontendArchive, "${PiTarget}:$RemoteDirectory/"))

    $remoteBackendArchive = "$RemoteDirectory/gugum-backend-$version-arm64.tar"
    $remoteFrontendArchive = "$RemoteDirectory/gugum-frontend-$version-arm64.tar"
    $remoteCommand = "sudo k3s ctr images import '$remoteBackendArchive' && sudo k3s ctr images import '$remoteFrontendArchive' && sudo k3s ctr images ls | grep -E 'gugum-(backend|frontend):$version' && rm -f '$remoteBackendArchive' '$remoteFrontendArchive'"

    Write-Host 'Importing images into the Pi K3s containerd store...'
    Invoke-ExternalCommand ssh @($sshConnectionOptions + @($PiTarget, $remoteCommand))
}
finally {
    if ($sshMasterStarted) {
        & ssh @sshConnectionOptions -O exit $PiTarget 2>$null
    }
}

Write-Host "Deploying Gugum $version with Helm..."
Invoke-ExternalCommand helm @(
    '--kubeconfig', $Kubeconfig,
    'upgrade', '--install', $ReleaseName, $chartDirectory,
    '--namespace', $Namespace,
    '--create-namespace',
    '--set-string', "application.backend.image.tag=$version",
    '--set-string', "application.frontend.image.tag=$version",
    '--wait', '--timeout', '10m'
)

Invoke-ExternalCommand kubectl @('--kubeconfig', $Kubeconfig, 'rollout', 'status', "deployment/$ReleaseName-backend", '--namespace', $Namespace, '--timeout=300s')
Invoke-ExternalCommand kubectl @('--kubeconfig', $Kubeconfig, 'rollout', 'status', "deployment/$ReleaseName-frontend", '--namespace', $Namespace, '--timeout=300s')

Write-Host "Gugum $version is deployed."
Invoke-ExternalCommand kubectl @('--kubeconfig', $Kubeconfig, 'get', 'deployment', "${ReleaseName}-backend", "${ReleaseName}-frontend", '--namespace', $Namespace, '-o', 'custom-columns=NAME:.metadata.name,IMAGE:.spec.template.spec.containers[0].image')
