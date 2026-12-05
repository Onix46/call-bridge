[CmdletBinding()]
param(
    [Parameter(Mandatory)]
    [string] $StageDirectory,
    [string] $RuntimeArchive,
    [string] $RuntimeChecksums
)

$ErrorActionPreference = 'Stop'
$repository = Split-Path -Parent $PSScriptRoot
$stage = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($StageDirectory)
if (Test-Path -LiteralPath $stage) { throw "Stage directory already exists: $stage" }
if ([bool]$RuntimeArchive -ne [bool]$RuntimeChecksums) {
    throw 'Supply the runtime archive and its checksums together.'
}

$serverModules = @(git -C $repository ls-tree -r --name-only HEAD -- local-server |
    Where-Object { $_ -match '^local-server/[^/]+\.mjs$' -and $_ -notlike '*.test.mjs' })
if ($LASTEXITCODE -ne 0 -or $serverModules -notcontains 'local-server/server.mjs') {
    throw 'Build from a Git checkout of Call Bridge.'
}
git -C $repository diff --quiet HEAD -- local-server windows extension scripts/bundle-authority.mjs
if ($LASTEXITCODE -ne 0) {
    throw 'Commit or discard local changes to the Windows package sources before building.'
}

$nodeVersion = 'v20.20.2'
$archiveName = "node-$nodeVersion-win-x64.zip"
$temporary = Join-Path ([System.IO.Path]::GetTempPath()) ("call-bridge-" + [guid]::NewGuid())
$null = New-Item -ItemType Directory -Path $temporary
try {
    if (!$RuntimeArchive) {
        $RuntimeArchive = Join-Path $temporary $archiveName
        $RuntimeChecksums = Join-Path $temporary 'SHASUMS256.txt'
        $distribution = "https://nodejs.org/dist/$nodeVersion"
        Invoke-WebRequest -UseBasicParsing "$distribution/$archiveName" -OutFile $RuntimeArchive
        Invoke-WebRequest -UseBasicParsing "$distribution/SHASUMS256.txt" -OutFile $RuntimeChecksums
    }

    $pattern = '^([a-fA-F0-9]{64})\s+\*?' + [regex]::Escape($archiveName) + '$'
    $entry = @(Get-Content -LiteralPath $RuntimeChecksums | Select-String -Pattern $pattern)
    if ($entry.Count -ne 1 -or (Get-FileHash -LiteralPath $RuntimeArchive -Algorithm SHA256).Hash -ne $entry[0].Matches[0].Groups[1].Value) {
        throw 'Windows Node.js archive checksum mismatch.'
    }
    Expand-Archive -LiteralPath $RuntimeArchive -DestinationPath $temporary
    $runtime = Join-Path $temporary "node-$nodeVersion-win-x64"

    $stagedRuntime = Join-Path $stage 'runtime'
    $stagedServer = Join-Path $stage 'local-server'
    $stagedWidget = Join-Path $stage 'extension'
    $null = New-Item -ItemType Directory -Path $stagedRuntime, $stagedServer, $stagedWidget
    Copy-Item -LiteralPath (Join-Path $runtime 'node.exe') -Destination $stagedRuntime
    Copy-Item -LiteralPath (Join-Path $runtime 'LICENSE') -Destination (Join-Path $stagedRuntime 'LICENSE.txt')

    $server = Join-Path $repository 'local-server'
    foreach ($module in $serverModules) {
        Copy-Item -LiteralPath (Join-Path $repository $module) -Destination $stagedServer
    }
    foreach ($name in 'package.json', 'package-lock.json', 'admin.html', 'admin.css', 'admin.js') {
        Copy-Item -LiteralPath (Join-Path $server $name) -Destination $stagedServer
    }

    $authority = Join-Path $PSScriptRoot 'approved-authority.json'
    $bundleAuthority = Join-Path $repository 'scripts/bundle-authority.mjs'
    & node $bundleAuthority $authority (Join-Path $stagedServer 'bundled-authority.json')
    if ($LASTEXITCODE -ne 0) { throw 'Invalid approved licensing authority.' }
    Push-Location $stagedServer
    try {
        $npm = if ($env:OS -eq 'Windows_NT') { 'npm.cmd' } else { 'npm' }
        & $npm ci --omit=dev --no-audit --no-fund
        if ($LASTEXITCODE -ne 0) { throw 'npm ci failed.' }
    } finally {
        Pop-Location
    }

    $extension = Join-Path $repository 'extension'
    foreach ($name in 'manifest.json', 'popup.html', 'popup.css', 'popup.js', 'worker.js', 'widget.mjs', 'chat-read.mjs', 'icon.png') {
        Copy-Item -LiteralPath (Join-Path $extension $name) -Destination $stagedWidget
    }
    foreach ($name in 'Start-CallBridge.cmd', 'Start-NetworkWizard.cmd', 'Open-Data.cmd', 'README.md',
        'Prepare-Network.ps1', 'Network-Settings.ps1', 'Network-Wizard.ps1', 'New-LocalCertificate.ps1') {
        Copy-Item -LiteralPath (Join-Path $PSScriptRoot $name) -Destination $stage
    }
} finally {
    Remove-Item -LiteralPath $temporary -Recurse -Force
}
