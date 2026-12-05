[CmdletBinding()]
param(
    [Parameter(Mandatory)][string] $Installer,
    [string] $PreviousInstaller
)

$ErrorActionPreference = 'Stop'
if ($env:OS -ne 'Windows_NT') { throw 'The installer test requires Windows.' }

$data = Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) 'CallBridge'
$uninstallKey = 'SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\CallBridge.Local_is1'
if ((Test-Path -LiteralPath $data) -or
    (Test-Path -LiteralPath "HKCU:\$uninstallKey") -or
    (Test-Path -LiteralPath "HKLM:\$uninstallKey")) {
    throw 'Use a fresh Windows test profile with no Call Bridge installation or local data.'
}

$mutex = $null
if ([Threading.Mutex]::TryOpenExisting('Local\CallBridge.Tray.v1', [ref] $mutex)) {
    $mutex.Dispose()
    throw 'A Call Bridge tray process is already running in this session.'
}
if ([Net.NetworkInformation.IPGlobalProperties]::GetIPGlobalProperties().GetActiveTcpListeners().Port -match '^876[56]$') {
    throw 'The Call Bridge ports are already in use. Run the test in an isolated Windows session.'
}

function Get-Setup([string] $Path) {
    $item = Get-Item -LiteralPath $Path
    if ($item -isnot [IO.FileInfo] -or $item.Extension -ne '.exe' -or
        ([string] $item.VersionInfo.ProductName).Trim() -ne 'Call Bridge Server') {
        throw 'Expected a Call Bridge Server installer executable.'
    }
    return $item
}

$setup = Get-Setup $Installer
$definition = Join-Path $PSScriptRoot 'CallBridge.iss'
$version = (Select-String -LiteralPath $definition -Pattern '^AppVersion=(.+)$').Matches[0].Groups[1].Value
if (([string] $setup.VersionInfo.ProductVersion).Trim() -ne $version) {
    throw "Candidate version differs from the checkout version $version."
}
$initialSetup = $setup
if ($PreviousInstaller) {
    $initialSetup = Get-Setup $PreviousInstaller
    if ([version] $initialSetup.VersionInfo.ProductVersion.Trim() -ge [version] $version) {
        throw 'The previous installer must have an older version than the candidate.'
    }
}

$install = Join-Path ([IO.Path]::GetTempPath()) ('Call Bridge install smoke ' + [guid]::NewGuid())
$configuration = Join-Path $data 'local-config.json'
$launch = Join-Path $install 'CallBridgeTray.exe'
$installerArguments = @('/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART', '/SP-', '/NOICONS', "/DIR=`"$install`"")

function Install-Setup([IO.FileInfo] $SetupFile) {
    $process = Start-Process -FilePath $SetupFile.FullName -ArgumentList $installerArguments -PassThru -Wait
    if ($process.ExitCode -ne 0 -or !(Test-Path -LiteralPath $launch -PathType Leaf)) {
        throw "Installation failed ($($process.ExitCode)): $($SetupFile.Name)"
    }
}

function Test-LocalPanel {
    try {
        $response = Invoke-WebRequest http://127.0.0.1:8766/ -UseBasicParsing -TimeoutSec 2
        return $response.StatusCode -eq 200
    } catch { return $false }
}

function Test-Tray {
    $tray = Start-Process -FilePath $launch -ArgumentList '--background' -PassThru
    try {
        for ($attempt=0; $attempt -lt 40 -and !$tray.HasExited -and !(Test-LocalPanel); $attempt++) {
            Start-Sleep -Milliseconds 250
        }
        if ($tray.HasExited -or !(Test-LocalPanel)) { throw 'Tray did not start the gateway.' }

        $second = Start-Process -FilePath $launch -ArgumentList '--background' -PassThru
        try {
            if (!$second.WaitForExit(3000) -or $second.ExitCode -ne 0) { throw 'Second launch did not reuse the existing tray.' }
            if (!(Test-LocalPanel)) { throw 'Second launch interrupted the local panel.' }
        } finally {
            if (!$second.HasExited) { Stop-Process -Id $second.Id }
        }
    } finally {
        if (!$tray.HasExited) {
            Stop-Process -Id $tray.Id
            if (!$tray.WaitForExit(5000)) { throw 'Tray did not exit.' }
        }
    }
    for ($attempt=0; $attempt -lt 25 -and (Test-LocalPanel); $attempt++) { Start-Sleep -Milliseconds 200 }
    if (Test-LocalPanel) { throw 'Gateway remained running after the tray exited.' }
}

Install-Setup $initialSetup
Test-Tray
$before = (Get-FileHash -LiteralPath $configuration -Algorithm SHA256).Hash
Install-Setup $setup
Test-Tray
if ((Get-FileHash -LiteralPath $configuration -Algorithm SHA256).Hash -ne $before) {
    throw 'Installing the candidate changed the local configuration.'
}

$wizard = Join-Path $install 'Network-Wizard.ps1'
if (!(Test-Path -LiteralPath (Join-Path $install 'Start-NetworkWizard.cmd') -PathType Leaf)) {
    throw 'Missing network wizard launcher.'
}
$powershell = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
$result = & $powershell -NoProfile -ExecutionPolicy RemoteSigned -STA -File $wizard -CheckStartup
if ($LASTEXITCODE -ne 0 -or $result -notcontains 'Call Bridge network wizard initialized') {
    throw 'Installed network wizard could not start.'
}

$uninstall = @(Get-ChildItem -LiteralPath $install -Filter 'unins*.exe' -File)
if ($uninstall.Count -ne 1) { throw 'Expected one uninstaller.' }
$removed = Start-Process -FilePath $uninstall[0].FullName -ArgumentList '/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART' -PassThru -Wait
if ($removed.ExitCode -ne 0 -or (Test-Path -LiteralPath $launch) -or
    (Get-FileHash -LiteralPath $configuration -Algorithm SHA256).Hash -ne $before) {
    throw 'Uninstall did not remove the launcher and preserve the local configuration.'
}

Get-FileHash -LiteralPath $setup.FullName -Algorithm SHA256
Write-Output 'PASS: installer, tray lifecycle, configuration retention and network wizard startup.'
