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

    [Parameter(Mandatory = $true)]
    [ValidatePattern('^gugum\.[a-z0-9-]+\.ts\.net$')]
    [string]$TailscaleFqdn,

    [string]$Kubeconfig = (Join-Path $env:USERPROFILE '.kube\home-platform.yaml'),

    [string]$Namespace = 'gugum',

    [string]$ReleaseName = 'gugum',

    [string]$PlatformChart = (Join-Path $PSScriptRoot '..\..\..\home-platform\helm\application'),

    [ValidateNotNullOrEmpty()]
    [string]$RemoteDirectory = '/tmp/gugum-images',

    [string]$SshKeyPath = (Join-Path $env:USERPROFILE '.ssh\gugum-deploy')
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

function Invoke-ExternalCommand {
    param(
        [Parameter(Mandatory = $true)]
        [string]$Command,

        [Parameter(Mandatory = $true)]
        [AllowEmptyString()]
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

foreach ($command in 'docker', 'scp', 'ssh', 'ssh-keygen', 'cmd.exe', 'helm', 'kubectl') {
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
if (-not (Test-Path -LiteralPath (Join-Path $PlatformChart 'Chart.yaml'))) {
    throw "Shared application chart not found: $PlatformChart. Pass -PlatformChart with the correct path."
}
$chartDirectory = $PlatformChart
$sshPublicKeyPath = "$SshKeyPath.pub"
$sshKeyOptions = @('-i', $SshKeyPath, '-o', 'IdentitiesOnly=yes', '-o', 'BatchMode=yes')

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

if (-not (Test-Path -LiteralPath $SshKeyPath)) {
    $sshKeyDirectory = Split-Path -Parent $SshKeyPath
    New-Item -ItemType Directory -Path $sshKeyDirectory -Force | Out-Null
    Write-Host "Creating the dedicated deployment key at $SshKeyPath..."
    # Windows PowerShell drops an empty native-process argument. cmd.exe preserves -N "" for ssh-keygen.
    $sshKeygenCommand = 'ssh-keygen -t ed25519 -f "' + $SshKeyPath + '" -N "" -C gugum-deploy'
    Invoke-ExternalCommand cmd.exe @('/d', '/c', $sshKeygenCommand)
}
if (-not (Test-Path -LiteralPath $sshPublicKeyPath)) {
    throw "Deployment public key was not found: $sshPublicKeyPath"
}

& ssh @sshKeyOptions -q $PiTarget exit
$sshKeyAuthorized = $LASTEXITCODE -eq 0
if (-not $sshKeyAuthorized) {
    $publicKey = (Get-Content -LiteralPath $sshPublicKeyPath -Raw).Trim()
    if ($publicKey -match "[\r\n']") {
        throw "Deployment public key contains an unsupported character: $sshPublicKeyPath"
    }

    $installKeyCommand = "umask 077; mkdir -p ~/.ssh; touch ~/.ssh/authorized_keys; grep -qxF '$publicKey' ~/.ssh/authorized_keys || printf '%s\n' '$publicKey' >> ~/.ssh/authorized_keys"
    Write-Host "Installing the deployment key on $PiTarget (use the existing SSH authentication if prompted)..."
    Invoke-ExternalCommand ssh @($PiTarget, $installKeyCommand)
}

Write-Host "Copying Gugum $version archives to the Pi..."
Invoke-ExternalCommand ssh @($sshKeyOptions + @($PiTarget, "mkdir -p '$RemoteDirectory'"))
Invoke-ExternalCommand scp @($sshKeyOptions + @($backendArchive, $frontendArchive, "${PiTarget}:$RemoteDirectory/"))

$remoteBackendArchive = "$RemoteDirectory/gugum-backend-$version-arm64.tar"
$remoteFrontendArchive = "$RemoteDirectory/gugum-frontend-$version-arm64.tar"
$remoteCommand = "sudo k3s ctr images import '$remoteBackendArchive' && sudo k3s ctr images import '$remoteFrontendArchive' && sudo k3s ctr images ls | grep -E 'gugum-(backend|frontend):$version' && rm -f '$remoteBackendArchive' '$remoteFrontendArchive'"

Write-Host 'Importing images into the Pi K3s containerd store...'
Invoke-ExternalCommand ssh @($sshKeyOptions + @($PiTarget, $remoteCommand))

Write-Host "Deploying Gugum $version with Helm..."
Invoke-ExternalCommand helm @(
    '--kubeconfig', $Kubeconfig,
    'upgrade', '--install', $ReleaseName, $chartDirectory,
    '--namespace', $Namespace,
    '--create-namespace',
    '--values', (Join-Path $repositoryRoot 'platform-values.yaml'),
    '--set-string', "tailscaleIngress.fqdn=$TailscaleFqdn",
    '--set-string', "infrastructure.namespace=$Namespace",
    '--set-string', "components.backend.image.tag=$version",
    '--set-string', "components.frontend.image.tag=$version",
    '--set-string', "routes[0].serviceName=$ReleaseName-frontend",
    '--wait', '--wait-for-jobs', '--timeout', '10m'
)

Write-Host 'Restarting Gugum workloads so the imported images are used...'
Invoke-ExternalCommand kubectl @('--kubeconfig', $Kubeconfig, 'rollout', 'restart', "deployment/$ReleaseName-backend", "deployment/$ReleaseName-frontend", '--namespace', $Namespace)
Invoke-ExternalCommand kubectl @('--kubeconfig', $Kubeconfig, 'rollout', 'status', "deployment/$ReleaseName-backend", '--namespace', $Namespace, '--timeout=300s')
Invoke-ExternalCommand kubectl @('--kubeconfig', $Kubeconfig, 'rollout', 'status', "deployment/$ReleaseName-frontend", '--namespace', $Namespace, '--timeout=300s')

Write-Host "Gugum $version is deployed."
Invoke-ExternalCommand kubectl @('--kubeconfig', $Kubeconfig, 'get', 'deployment', "${ReleaseName}-backend", "${ReleaseName}-frontend", '--namespace', $Namespace, '-o', 'custom-columns=NAME:.metadata.name,IMAGE:.spec.template.spec.containers[0].image')
