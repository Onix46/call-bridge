# Explicit interactive preparation; never modifies trusted root stores or firewall.
$ErrorActionPreference = 'Stop'
$data = Join-Path $env:LOCALAPPDATA 'CallBridge'
New-Item -ItemType Directory -Path $data -Force | Out-Null
$cert = Join-Path $data 'tls-cert.pem'
$key = Join-Path $data 'tls-key.pem'
if ((Test-Path $cert) -or (Test-Path $key)) { throw 'Existing TLS files found. No files were changed.' }
$ips = @(Get-NetIPAddress -AddressFamily IPv4 | Where-Object {
 $_.IPAddress -match '^(10\.|192\.168\.|172\.(1[6-9]|2[0-9]|3[01])\.)' -and $_.AddressState -eq 'Preferred'
} | Select-Object -ExpandProperty IPAddress -Unique)
if (!$ips.Count) { throw 'No private IPv4 address found.' }
for ($i=0; $i -lt $ips.Count; $i++) { Write-Host "$($i+1): $($ips[$i])" }
[int]$selection = 0
if (![int]::TryParse((Read-Host 'Choose LAN address number'), [ref]$selection) -or $selection -lt 1 -or $selection -gt $ips.Count) { throw 'Invalid selection.' }
$ip = $ips[$selection-1]
Write-Host 'Creates a certificate request and private key locally. A trusted CA must sign the request before LAN is enabled.'
if ((Read-Host 'Type YES to continue') -cne 'YES') { exit 0 }
$inf = Join-Path $data 'callbridge-tls-request.inf'
$req = Join-Path $data 'callbridge-tls-request.req'
if ((Test-Path $inf) -or (Test-Path $req)) { throw 'Existing request found.' }
@"
[Version]
Signature="`$Windows NT$"
[NewRequest]
Subject="CN=$ip"
KeyLength=2048
KeyAlgorithm=RSA
HashAlgorithm=sha256
Exportable=TRUE
MachineKeySet=FALSE
RequestType=PKCS10
[Extensions]
2.5.29.17="{text}"
_continue_="IPAddress=$ip"
[EnhancedKeyUsageExtension]
OID=1.3.6.1.5.5.7.3.1
"@ | Set-Content -LiteralPath $inf -Encoding ascii
& certreq.exe -new $inf $req
if ($LASTEXITCODE -ne 0) { throw 'Certificate request failed.' }
Write-Host "Request: $req"
Write-Host 'Ask your trusted CA administrator to sign it. The private key remains in the Windows user key store.'
Write-Host 'The administrator must export the signed chain and matching key as PEM to tls-cert.pem and tls-key.pem. No trust or firewall changes were made.'
