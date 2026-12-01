param([ValidateSet('Status','Enable','Disable')][string]$Action='Status',[string]$Address,[string]$ExpectedSid,[switch]$Confirmed)
$ErrorActionPreference='Stop'
$data=Join-Path $env:LOCALAPPDATA 'CallBridge'
$node=Join-Path $PSScriptRoot 'runtime\node.exe'
$rule='CallBridge.Local.HTTPS.8765'
$flag=Join-Path $data 'lan-enabled.json'
function Get-EligibleAddresses {
 @(Get-NetIPAddress -AddressFamily IPv4 | Where-Object {
  $_.AddressState -eq 'Preferred' -and $_.IPAddress -match '^(10\.|192\.168\.|172\.(1[6-9]|2[0-9]|3[01])\.)' -and
  (Get-NetConnectionProfile -InterfaceIndex $_.InterfaceIndex -ErrorAction SilentlyContinue).NetworkCategory -eq 'Private'
 } | Select-Object -ExpandProperty IPAddress -Unique)
}
if($Action -eq 'Status'){
 Write-Host 'Call Bridge network status'
 Write-Host ('Private network addresses: '+((Get-EligibleAddresses) -join ', '))
 Write-Host ('LAN configuration exists: '+(Test-Path $flag))
 Write-Host ('Certificate exists: '+(Test-Path (Join-Path $data 'tls-cert.pem')))
 Write-Host ('Key exists: '+(Test-Path (Join-Path $data 'tls-key.pem')))
 Get-NetFirewallRule -Name $rule -ErrorAction SilentlyContinue | Select-Object Name,Enabled,Profile,Action | Format-Table
 return
}
$principal=New-Object Security.Principal.WindowsPrincipal([Security.Principal.WindowsIdentity]::GetCurrent())
if(!$principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)){throw 'Administrator approval is required for firewall changes.'}
if($ExpectedSid -and [Security.Principal.WindowsIdentity]::GetCurrent().User.Value -ne $ExpectedSid){throw 'Use the same Windows account for administrator approval.'}
if($Action -eq 'Disable'){
 if((Read-Host 'Stop Call Bridge first. Type DISABLE to remove its LAN configuration and rule') -cne 'DISABLE'){return}
 Remove-Item -LiteralPath $flag -Force -ErrorAction SilentlyContinue
 Remove-NetFirewallRule -Name $rule -ErrorAction SilentlyContinue
 Write-Host 'Restart Call Bridge to use loopback only.'
 return
}
if(!(Test-Path $node)){throw 'Bundled runtime missing.'}
if((Get-NetFirewallProfile -Profile Private).Enabled -ne $true){throw 'Enable Windows Firewall for Private networks before proceeding.'}
$ips=Get-EligibleAddresses
if(!$ips.Count){throw 'No eligible private network. Do not change a public network to Private unless you trust it.'}
if($Address){if($Address -notin $ips){throw 'Selected private address is no longer available.'};$ip=$Address}
else{
 for($i=0;$i -lt $ips.Count;$i++){Write-Host "$($i+1): $($ips[$i])"}
 [int]$choice=0
 if(![int]::TryParse((Read-Host 'Choose server address number'),[ref]$choice) -or $choice -lt 1 -or $choice -gt $ips.Count){throw 'Invalid choice.'}
 $ip=$ips[$choice-1]
}
& $node (Join-Path $PSScriptRoot 'local-server\check-network.mjs') $data $ip
if($LASTEXITCODE -ne 0){throw 'Certificate validation failed. No firewall changes made.'}
Write-Host "Allow only TCP 8765 on $ip from LocalSubnet, Private profile, bundled Node executable."
Write-Host 'No UDP discovery rule, internet port forwarding or root CA installation.'
if(!$Confirmed -and (Read-Host 'Stop Call Bridge first. Type ENABLE to continue') -cne 'ENABLE'){return}
if(Test-Path $flag){throw 'Disable the existing LAN configuration before replacing it.'}
if(Get-NetFirewallRule -Name $rule -ErrorAction SilentlyContinue){throw 'Existing Call Bridge rule found. Disable it first.'}
try{
 New-NetFirewallRule -Name $rule -DisplayName 'Call Bridge local HTTPS' -Direction Inbound -Action Allow -Enabled True -Profile Private -Protocol TCP -LocalPort 8765 -LocalAddress $ip -RemoteAddress LocalSubnet -Program $node -EdgeTraversalPolicy Block | Out-Null
 @{address=$ip} | ConvertTo-Json -Compress | Set-Content -LiteralPath $flag -Encoding ascii
}catch{
 Remove-Item -LiteralPath $flag -Force -ErrorAction SilentlyContinue
 Remove-NetFirewallRule -Name $rule -ErrorAction SilentlyContinue
 throw
}
Write-Host 'Restart Call Bridge. Confirm HTTPS trust separately on each client.'
