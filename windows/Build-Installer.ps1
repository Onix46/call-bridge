[CmdletBinding()]
param(
    [string] $StageDirectory,
    [string] $OutputDirectory = (Join-Path $PSScriptRoot 'output'),
    [string] $InnoCompiler
)

$ErrorActionPreference = 'Stop'
if ($env:OS -ne 'Windows_NT') { throw 'Building the installer requires Windows.' }
if (!$InnoCompiler) {
    $InnoCompiler = Join-Path ${env:ProgramFiles(x86)} 'Inno Setup 6\ISCC.exe'
}
if (!(Test-Path -LiteralPath $InnoCompiler -PathType Leaf)) { throw "Inno Setup 6 compiler not found: $InnoCompiler" }
$compiler = Join-Path $env:SystemRoot 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
if (!(Test-Path -LiteralPath $compiler -PathType Leaf)) { throw ".NET Framework compiler not found: $compiler" }

$temporaryStage = !$StageDirectory
if ($temporaryStage) {
    $StageDirectory = Join-Path ([System.IO.Path]::GetTempPath()) ("call-bridge-" + [guid]::NewGuid())
}
$stage = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($StageDirectory)
$output = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($OutputDirectory)
$definition = Join-Path $PSScriptRoot 'CallBridge.iss'
$name = (Select-String -LiteralPath $definition -Pattern '^OutputBaseFilename=(.+)$').Matches[0].Groups[1].Value
$versionEntry = @(Select-String -LiteralPath $definition -Pattern '^AppVersion=(\d+\.\d+\.\d+)$')
if ($versionEntry.Count -ne 1) { throw 'Expected exactly one numeric installer version.' }
$version = $versionEntry[0].Matches[0].Groups[1].Value
$installer = Join-Path $output "$name.exe"
if (Test-Path -LiteralPath $installer) { throw "Installer already exists: $installer. Choose another output directory." }

try {
    & (Join-Path $PSScriptRoot 'Stage-WindowsPackage.ps1') -StageDirectory $stage
    $source = Join-Path $PSScriptRoot 'CallBridgeTray.cs'
    $tray = Join-Path $stage 'CallBridgeTray.exe'
    $buildInfo = Join-Path $stage 'BuildInfo.cs'
    Set-Content -LiteralPath $buildInfo -Encoding ASCII -Value ('[assembly: System.Reflection.AssemblyVersion("' + $version + '.0")]')
    $icon = Join-Path $PSScriptRoot 'CallBridge.ico'
    & $compiler "/win32icon:$icon" /nologo /target:winexe /platform:x64 /utf8output /codepage:65001 /r:System.Windows.Forms.dll /r:System.Drawing.dll "/out:$tray" $source $buildInfo
    $compileExit = $LASTEXITCODE
    Remove-Item -LiteralPath $buildInfo -Force
    if ($compileExit -ne 0) { throw 'Tray compilation failed.' }

    & $InnoCompiler "/DStageDirectory=$stage" "/O$output" $definition
    if ($LASTEXITCODE -ne 0 -or !(Test-Path -LiteralPath $installer -PathType Leaf)) { throw 'Installer build failed.' }
    Get-FileHash -LiteralPath $installer -Algorithm SHA256
} finally {
    if ($temporaryStage -and (Test-Path -LiteralPath $stage)) {
        Remove-Item -LiteralPath $stage -Recurse -Force
    }
}
