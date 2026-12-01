param([ValidateSet('Status','Enable','Disable')][string]$Action='Status',[string]$Address,[string]$ExpectedSid,[switch]$Confirmed,[switch]$ShowErrors)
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
$rule='CallBridge.Local.HTTPS.8765'
$flag=Join-Path $data 'lan-enabled.json'
function Get-PrivateFirewallProfile {
 Get-NetFirewallProfile -Name Private -PolicyStore ActiveStore
}
function Get-EligibleAddresses {
 @(Get-NetIPAddress -AddressFamily IPv4 | Where-Object {
  $_.AddressState -eq 'Preferred' -and $_.IPAddress -match '^(10\.|192\.168\.|172\.(1[6-9]|2[0-9]|3[01])\.)' -and
  (Get-NetConnectionProfile -InterfaceIndex $_.InterfaceIndex -ErrorAction SilentlyContinue).NetworkCategory -eq 'Private'
 } | Select-Object -ExpandProperty IPAddress -Unique)
}
if($Action -eq 'Status'){
 Write-Host 'Call Bridge network status'
 Write-Host ('Private firewall enabled: '+(Get-PrivateFirewallProfile).Enabled)
 Write-Host ('Private network addresses: '+((Get-EligibleAddresses) -join ', '))
 Write-Host ('LAN configuration exists: '+(Test-Path $flag))
 Write-Host ('Certificate exists: '+(Test-Path (Join-Path $data 'tls-cert.pem')))
 Write-Host ('Key exists: '+(Test-Path (Join-Path $data 'tls-key.pem')))
 Get-NetFirewallRule -Name $rule -ErrorAction SilentlyContinue | Select-Object Name,Enabled,Profile,Action | Format-Table
 return
}
$principal=New-Object Security.Principal.WindowsPrincipal([Security.Principal.WindowsIdentity]::GetCurrent())
if(!$principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)){throw 'Для изменения брандмауэра нужны права администратора.'}
if($ExpectedSid -and [Security.Principal.WindowsIdentity]::GetCurrent().User.Value -ne $ExpectedSid){throw 'Windows запросила повышение прав под другой учётной записью. Повышение должно быть выполнено под той же учётной записью, где установлен и запущен Call Bridge.'}
if($Action -eq 'Disable'){
 if((Read-Host 'Stop Call Bridge first. Type DISABLE to remove its LAN configuration and rule') -cne 'DISABLE'){return}
 Remove-Item -LiteralPath $flag -Force -ErrorAction SilentlyContinue
 Remove-NetFirewallRule -Name $rule -ErrorAction SilentlyContinue
 Write-Host 'Restart Call Bridge to use loopback only.'
 return
}
if(!(Test-Path $node)){throw 'В папке установки не найден встроенный Node.js.'}
if([string](Get-PrivateFirewallProfile).Enabled -ne 'True'){throw 'Включите брандмауэр Windows для частной сети, затем повторите настройку.'}
$ips=Get-EligibleAddresses
if(!$ips.Count){throw 'Не найден активный адрес частной сети. Проверьте подключение Windows.'}
if($Address){if($Address -notin $ips){throw 'Выбранный адрес частной сети больше недоступен. Обновите список в мастере.'};$ip=$Address}
else{
 for($i=0;$i -lt $ips.Count;$i++){Write-Host "$($i+1): $($ips[$i])"}
 [int]$choice=0
 if(![int]::TryParse((Read-Host 'Choose server address number'),[ref]$choice) -or $choice -lt 1 -or $choice -gt $ips.Count){throw 'Invalid choice.'}
 $ip=$ips[$choice-1]
}
& $node (Join-Path $PSScriptRoot 'local-server\check-network.mjs') $data $ip
if($LASTEXITCODE -ne 0){throw 'Сертификат не соответствует выбранному адресу. Правило брандмауэра не изменено.'}
Write-Host "Allow only TCP 8765 on $ip from LocalSubnet, Private profile, bundled Node executable."
Write-Host 'No UDP discovery rule, internet port forwarding or root CA installation.'
if(!$Confirmed -and (Read-Host 'Stop Call Bridge first. Type ENABLE to continue') -cne 'ENABLE'){return}
if(Test-Path $flag){throw 'Настройка локальной сети уже сохранена.'}
if(Get-NetFirewallRule -Name $rule -ErrorAction SilentlyContinue){throw 'Правило брандмауэра Call Bridge уже существует, но настройка сети не сохранена. Проверьте существующее правило перед повторной настройкой.'}
try{
 New-NetFirewallRule -Name $rule -DisplayName 'Call Bridge local HTTPS' -Direction Inbound -Action Allow -Enabled True -Profile Private -Protocol TCP -LocalPort 8765 -LocalAddress $ip -RemoteAddress LocalSubnet -Program $node -EdgeTraversalPolicy Block | Out-Null
 @{address=$ip} | ConvertTo-Json -Compress | Set-Content -LiteralPath $flag -Encoding ascii
}catch{
 Remove-Item -LiteralPath $flag -Force -ErrorAction SilentlyContinue
 Remove-NetFirewallRule -Name $rule -ErrorAction SilentlyContinue
 throw
}
Write-Host 'Restart Call Bridge. Confirm HTTPS trust separately on each client.'
