$ErrorActionPreference='Stop'
$data=Join-Path $env:LOCALAPPDATA 'CallBridge'
$ips=@(Get-NetIPAddress -AddressFamily IPv4 | Where-Object {
 $_.AddressState -eq 'Preferred' -and $_.IPAddress -match '^(10\.|192\.168\.|172\.(1[6-9]|2[0-9]|3[01])\.)' -and
 (Get-NetConnectionProfile -InterfaceIndex $_.InterfaceIndex -ErrorAction SilentlyContinue).NetworkCategory -eq 'Private'
} | Select-Object -ExpandProperty IPAddress -Unique)
if(!$ips.Count){Write-Host 'Нет доверенной частной сети. Проверьте подключение Windows.';return}
for($i=0;$i -lt $ips.Count;$i++){Write-Host "$($i+1): $($ips[$i])"}
$choice=1
if($ips.Count -gt 1){if(![int]::TryParse((Read-Host 'Выберите номер адреса'),[ref]$choice) -or $choice -lt 1 -or $choice -gt $ips.Count){return}}
$ip=$ips[$choice-1]
Write-Host "Локальный сервер: https://$($ip):8765"
if(!(Test-Path (Join-Path $data 'tls-cert.pem')) -and !(Test-Path (Join-Path $data 'tls-key.pem'))){
 $pwsh=Get-Command pwsh.exe -ErrorAction SilentlyContinue
 if(!$pwsh){Write-Host 'Для автоматического создания сертификата пока требуется PowerShell 7. Можно использовать сертификат вашей организации.';return}
 if((Read-Host 'Создать локальный сертификат? Введите ДА') -cne 'ДА'){return}
 & $pwsh.Source -NoProfile -File (Join-Path $PSScriptRoot 'New-LocalCertificate.ps1') -Address $ip -Data $data
 if($LASTEXITCODE -ne 0){throw 'Сертификат не создан.'}
}
$node=Join-Path $PSScriptRoot 'runtime\node.exe'
& $node (Join-Path $PSScriptRoot 'local-server\check-network.mjs') $data $ip
if($LASTEXITCODE -ne 0){throw 'Сертификат не соответствует выбранному адресу.'}
Write-Host 'Для подключения устройств потребуется доверие к сертификату. Не отключайте проверку TLS.'
Write-Host 'Остановите сервер перед включением сети. Windows запросит разрешение администратора.'
if((Read-Host 'Перейти к включению сети? Введите ДА') -cne 'ДА'){return}
Start-Process powershell.exe -Verb RunAs -ArgumentList @('-NoProfile','-File',('"' + (Join-Path $PSScriptRoot 'Network-Settings.ps1') + '"'),'-Action','Enable')
