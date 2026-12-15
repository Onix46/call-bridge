param([ValidateSet('Status','List','Enable','Disable')][string]$Action='Status',[string]$Address,[string]$ExpectedSid,[switch]$AddressCertificate,[switch]$Confirmed,[switch]$ShowErrors)
$ErrorActionPreference='Stop'
trap {
 if(!$ShowErrors){break}
 Add-Type -AssemblyName System.Windows.Forms
 $message='Не удалось включить локальную сеть.'+[Environment]::NewLine+[Environment]::NewLine+$_.Exception.Message
 [void][Windows.Forms.MessageBox]::Show($message,'Call Bridge — настройка сети','OK','Error')
 exit 2
}
$data=Join-Path $env:LOCALAPPDATA 'CallBridge'
$node=Join-Path $PSScriptRoot 'runtime\node.exe'
$legacyRule='CallBridge.Local.HTTPS.8765'
$rule='CallBridge.Local.HTTPS.8765.Adapter'
$policy='local-adapter-v2'
$flag=Join-Path $data 'lan-enabled.json'
function Get-EligibleNetworkBindings {
 $candidates=@(Get-NetIPAddress -AddressFamily IPv4 | ForEach-Object {
  if($_.AddressState -ne 'Preferred' -or $_.IPAddress -notmatch '^(10\.|192\.168\.|172\.(1[6-9]|2[0-9]|3[01])\.)'){return}
  $profile=Get-NetConnectionProfile -InterfaceIndex $_.InterfaceIndex -ErrorAction SilentlyContinue
  if([string]$profile.NetworkCategory -in @('Private','Public')){
   [pscustomobject]@{IPAddress=$_.IPAddress; InterfaceAlias=$_.InterfaceAlias; Profile=[string]$profile.NetworkCategory}
  }
 })
 $candidates | Group-Object IPAddress | Where-Object Count -eq 1 | ForEach-Object {$_.Group[0]} | Sort-Object IPAddress
}
if($Action -eq 'List'){
 Get-EligibleNetworkBindings
 return
}
if($Action -eq 'Status'){
 Write-Host 'Call Bridge network status'
 foreach($profile in @('Private','Public')){
  Write-Host ("${profile} firewall enabled: "+(Get-NetFirewallProfile -Name $profile -PolicyStore ActiveStore).Enabled)
 }
 Write-Host ('Local network addresses: '+((Get-EligibleNetworkBindings | ForEach-Object {"$($_.IPAddress) ($($_.Profile))"}) -join ', '))
 Write-Host ('LAN configuration exists: '+(Test-Path $flag))
 Write-Host ('Certificate exists: '+(Test-Path (Join-Path $data 'tls-cert.pem')))
 Write-Host ('Key exists: '+(Test-Path (Join-Path $data 'tls-key.pem')))
 Get-NetFirewallRule -Name $rule,$legacyRule -ErrorAction SilentlyContinue | Select-Object Name,Enabled,Profile,Action | Format-Table
 return
}
$principal=New-Object Security.Principal.WindowsPrincipal([Security.Principal.WindowsIdentity]::GetCurrent())
if(!$principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)){throw 'Для изменения брандмауэра нужны права администратора.'}
if($ExpectedSid -and [Security.Principal.WindowsIdentity]::GetCurrent().User.Value -ne $ExpectedSid){throw 'Windows запросила повышение прав под другой учётной записью. Повышение должно быть выполнено под той же учётной записью, где установлен и запущен Call Bridge.'}
if($Action -eq 'Disable'){
 if((Read-Host 'Stop Call Bridge first. Type DISABLE to remove its LAN configuration and rule') -cne 'DISABLE'){return}
 Remove-Item -LiteralPath $flag -Force -ErrorAction SilentlyContinue
 Remove-NetFirewallRule -Name $rule,$legacyRule,($rule+'.*') -ErrorAction SilentlyContinue
 Write-Host 'Restart Call Bridge to use loopback only.'
 return
}
if(!(Test-Path $node)){throw 'В папке установки не найден встроенный Node.js.'}
$bindings=@(Get-EligibleNetworkBindings)
if(!$bindings.Count){throw 'Не найден активный локальный IPv4-адрес. Проверьте подключение Windows.'}
if($Address){
 $binding=$bindings | Where-Object IPAddress -eq $Address
 if(!$binding){throw 'Выбранный локальный адрес больше недоступен. Обновите список в мастере.'}
}else{
 for($i=0;$i -lt $bindings.Count;$i++){Write-Host "$($i+1): $($bindings[$i].IPAddress) ($($bindings[$i].Profile))"}
 [int]$choice=0
 if(![int]::TryParse((Read-Host 'Choose server address number'),[ref]$choice) -or $choice -lt 1 -or $choice -gt $bindings.Count){throw 'Invalid choice.'}
 $binding=$bindings[$choice-1]
}
$ip=$binding.IPAddress
if([string](Get-NetFirewallProfile -Name $binding.Profile -PolicyStore ActiveStore).Enabled -ne 'True'){throw 'Включите брандмауэр Windows для текущего сетевого профиля, затем повторите настройку.'}
$certificateDirectory=if($AddressCertificate){Join-Path $data ('network-'+$ip)}else{$data}
& $node (Join-Path $PSScriptRoot 'local-server\check-network.mjs') $certificateDirectory $ip
if($LASTEXITCODE -ne 0){throw 'Сертификат не соответствует выбранному адресу. Правило брандмауэра не изменено.'}
Write-Host "Allow only TCP 8765 on $ip from LocalSubnet, the selected adapter and bundled Node executable."
Write-Host 'Applies to Private and Public profiles. No UDP rule or internet port forwarding.'
if(!$Confirmed -and (Read-Host 'Stop Call Bridge first. Type ENABLE to continue') -cne 'ENABLE'){return}
# Serialize changes to the rule and the active configuration.
$lock=[IO.File]::Open((Join-Path $data 'network-update.lock'),'OpenOrCreate','ReadWrite','None')
try{
 $saved=if(Test-Path $flag){Get-Content -Raw -LiteralPath $flag | ConvertFrom-Json}
 $newRule=$rule+'.'+[guid]::NewGuid().ToString('N')
 $pending=Join-Path $data ('lan-'+[guid]::NewGuid().ToString('N')+'.tmp')
 $config=@{address=$ip;networkPolicy=$policy;firewallRule=$newRule}
 if($AddressCertificate){$config.tlsLayout='per-address'}
 $created=$false
 try{
  $config | ConvertTo-Json -Compress | Set-Content -LiteralPath $pending -Encoding ascii
  $alias=[System.Management.Automation.WildcardPattern]::Escape($binding.InterfaceAlias)
  New-NetFirewallRule -Name $newRule -DisplayName 'Call Bridge local HTTPS' -Direction Inbound -Action Allow -Enabled True -Profile Private,Public -Protocol TCP -LocalPort 8765 -LocalAddress $ip -RemoteAddress LocalSubnet -InterfaceAlias $alias -Program $node -EdgeTraversalPolicy Block | Out-Null
  $created=$true
  if(Test-Path $flag){[IO.File]::Replace($pending,$flag,$pending+'.bak')}else{[IO.File]::Move($pending,$flag)}
 }catch{
  if($created){Remove-NetFirewallRule -Name $newRule -ErrorAction SilentlyContinue}
  throw
 }finally{Remove-Item -LiteralPath $pending,($pending+'.bak') -Force -ErrorAction SilentlyContinue}
 $retired=@($rule,$legacyRule)
 if($saved.firewallRule -match '^CallBridge\.Local\.HTTPS\.8765\.Adapter\.[0-9a-f]{32}$'){$retired+=$saved.firewallRule}
 Remove-NetFirewallRule -Name $retired -ErrorAction SilentlyContinue
}finally{$lock.Dispose()}
