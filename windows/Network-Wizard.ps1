param([switch]$CheckStartup)
$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
[Windows.Forms.Application]::EnableVisualStyles()
$data=Join-Path $env:LOCALAPPDATA 'CallBridge'
$node=Join-Path $PSScriptRoot 'runtime\node.exe'
$ca=Join-Path $data 'callbridge-ca.cer'
$flag=Join-Path $data 'lan-enabled.json'
$settings=Join-Path $PSScriptRoot 'Network-Settings.ps1'
$form=New-Object Windows.Forms.Form
$form.Text='Call Bridge — настройка сети'
$form.ClientSize=New-Object Drawing.Size(550,510)
$form.StartPosition='CenterScreen'
$form.FormBorderStyle='FixedDialog'
$form.MaximizeBox=$false
$form.Font=New-Object Drawing.Font('Segoe UI',10)
function Add-Label($text,$x,$y,$w,$h){
 $l=New-Object Windows.Forms.Label
 $l.Text=$text;$l.SetBounds($x,$y,$w,$h);$form.Controls.Add($l);return $l
}
function Add-Button($text,$x,$y,$w){
 $b=New-Object Windows.Forms.Button
 $b.Text=$text;$b.SetBounds($x,$y,$w,36);$form.Controls.Add($b);return $b
}
$title=Add-Label 'Защищённое подключение устройств' 24 20 500 32
$title.Font=New-Object Drawing.Font('Segoe UI',16,[Drawing.FontStyle]::Bold)
$null=Add-Label '1. Выберите локальный адрес компьютера. Профиль сети Windows менять не нужно.' 24 65 500 45
$list=New-Object Windows.Forms.ComboBox
$list.DropDownStyle='DropDownList';$list.SetBounds(24,111,340,32);$form.Controls.Add($list)
$refresh=Add-Button 'Обновить' 380 107 145
$null=Add-Label '2. Создайте индивидуальный сертификат сервера. Существующие сертификаты не заменяются.' 24 158 500 45
$create=Add-Button 'Подготовить сертификат' 24 207 245
$export=Add-Button 'Сохранить открытый CA' 280 207 245
$null=Add-Label '3. Разрешите локальные соединения. Windows запросит подтверждение администратора. Затем перезапустите Call Bridge.' 24 256 500 55
$enable=Add-Button 'Включить локальную сеть' 24 315 245
$close=Add-Button 'Закрыть' 380 315 145
$trust=Add-Button 'Доверять на этом ПК' 24 365 245
$null=Add-Label 'Для браузера в текущей учётной записи Windows.' 280 363 245 45
$status=Add-Label '' 24 425 500 68
function Refresh-Addresses {
 $list.Items.Clear()
 $bindings=@(& $settings -Action List)
 foreach($binding in $bindings){[void]$list.Items.Add($binding.IPAddress)}
 if(Test-Path -LiteralPath $flag){
  try{
   $previous=(Get-Content -Raw -LiteralPath $flag | ConvertFrom-Json).address
   if($previous -and $list.Items.Contains($previous)){$list.SelectedItem=$previous}
  }catch{}
 }
 if($bindings.Count -eq 1){$list.SelectedIndex=0}
 Update-State
}
function Update-State {
 $selected=$list.SelectedIndex -ge 0
 $hasCert=(Test-Path (Join-Path $data 'tls-cert.pem')) -or (Test-Path (Join-Path $data 'tls-key.pem'))
 $create.Enabled=$selected -and !$hasCert
 $export.Enabled=Test-Path -LiteralPath $ca
 $trust.Enabled=$selected -and $hasCert -and $export.Enabled
 $saved=$null
 if(Test-Path -LiteralPath $flag){
  try{$saved=Get-Content -Raw -LiteralPath $flag | ConvertFrom-Json}catch{}
 }
 $mismatch=$selected -and $saved -and $saved.address -ne [string]$list.SelectedItem
 $configured=$selected -and !$mismatch -and $saved.networkPolicy -eq 'local-adapter-v2'
 $enable.Enabled=$selected -and $hasCert -and !$configured -and (!$saved -or $saved.address -eq [string]$list.SelectedItem)
 $status.Text=if(!$list.Items.Count){'Локальный IPv4-адрес не найден. Проверьте подключение Windows.'}elseif(!$selected){'Выберите локальный адрес компьютера из списка.'}elseif($mismatch){"Сохранён адрес $($saved.address). Выберите его в списке. Если его нет, подключите компьютер к прежней сети или восстановите прежний адрес в настройках роутера, затем нажмите «Обновить»."}elseif($configured){'Сеть настроена. Проверьте HTTPS при подключении устройств.'}elseif($saved){'Можно обновить правило для сохранённого адреса без смены профиля сети.'}elseif($hasCert){'Сертификат найден. Проверьте адрес и включите сеть.'}else{'Выберите адрес и подготовьте сертификат.'}
}
function Show-Error($message){[void][Windows.Forms.MessageBox]::Show($message,'Call Bridge','OK','Error')}
$list.add_SelectedIndexChanged({Update-State})
$refresh.add_Click({try{Refresh-Addresses}catch{Show-Error 'Не удалось получить список сетей.'}})
$create.add_Click({
 try{
  $create.Enabled=$false;$status.Text='Создание сертификата…';$form.Refresh()
  $output=& $node (Join-Path $PSScriptRoot 'local-server\local-certificate.mjs') $data ([string]$list.SelectedItem) 2>&1
  if($LASTEXITCODE -ne 0){throw 'Не удалось создать сертификат. Существующие файлы не изменены.'}
  Update-State;$status.Text='Сертификат создан. '+($output -join ' ')
 }catch{Show-Error $_.Exception.Message;Update-State}
})
$export.add_Click({
 try{
  $dialog=New-Object Windows.Forms.SaveFileDialog
  $dialog.FileName='callbridge-ca.cer';$dialog.Filter='Сертификат (*.cer)|*.cer';$dialog.OverwritePrompt=$true
  if($dialog.ShowDialog() -eq 'OK'){
   if([IO.Path]::GetFullPath($dialog.FileName) -eq [IO.Path]::GetFullPath($ca)){return}
   Copy-Item -LiteralPath $ca -Destination $dialog.FileName -Force
   $status.Text='Сохранён только открытый сертификат. Сверьте его отпечаток перед установкой доверия.'
  }
 }catch{Show-Error 'Не удалось сохранить сертификат.'}
})
$trust.add_Click({
 $store=$null
 $certificate=$null
 try{
  $ip=[string]$list.SelectedItem
  $result=& $node (Join-Path $PSScriptRoot 'local-server\check-network.mjs') $data $ip '--trust-root' 2>&1
  if($LASTEXITCODE -ne 0){throw 'Сертификат мастера отсутствует или не соответствует адресу и сертификату шлюза.'}
  $root=($result -join [Environment]::NewLine) | ConvertFrom-Json
  $bytes=[Convert]::FromBase64String($root.certificate)
  $certificate=[Security.Cryptography.X509Certificates.X509Certificate2]::new($bytes)
  $store=[Security.Cryptography.X509Certificates.X509Store]::new('Root','CurrentUser')
  $store.Open('ReadOnly')
  $present=$store.Certificates.Find('FindByThumbprint',$certificate.Thumbprint,$false).Count -gt 0
  $store.Close()
  if(!$present){
   $message="Добавить корневой сертификат этого шлюза Call Bridge в доверенные сертификаты текущего пользователя Windows? Это влияет на программы, использующие это хранилище."+[Environment]::NewLine+[Environment]::NewLine+"SHA-256: "+$root.fingerprint
   if([Windows.Forms.MessageBox]::Show($form,$message,'Call Bridge — доверие к сертификату','YesNo','Question') -ne 'Yes'){return}
   $store.Open('ReadWrite')
   $store.Add($certificate)
   if($store.Certificates.Find('FindByThumbprint',$certificate.Thumbprint,$false).Count -eq 0){throw 'Windows не сохранила доверие к сертификату.'}
  }
  $status.Text='Сертификат доверен. Откройте проверку HTTPS в новой вкладке. Если браузер всё ещё предупреждает о сертификате, попробуйте перезапустить его.'
 }catch{Show-Error $_.Exception.Message}
 finally{
  if($store){$store.Close()}
  if($certificate){$certificate.Dispose()}
 }
})
$enable.add_Click({
 try{
  $ip=[string]$list.SelectedItem
  $output=& $node (Join-Path $PSScriptRoot 'local-server\check-network.mjs') $data $ip 2>&1
  if($LASTEXITCODE -ne 0){throw 'Сертификат не соответствует выбранному адресу.'}
  if([Windows.Forms.MessageBox]::Show("Разрешить подключение Call Bridge с устройств в локальной сети к $ip на выбранном адаптере? Доступ возможен в частном и общедоступном профилях Windows. Остановите шлюз перед продолжением.",'Подтверждение','YesNo','Question') -ne 'Yes'){return}
  $sid=[Security.Principal.WindowsIdentity]::GetCurrent().User.Value
  $arguments='-NoProfile -NonInteractive -ExecutionPolicy RemoteSigned -STA -File "{0}" -Action Enable -Address {1} -ExpectedSid {2} -Confirmed -ShowErrors' -f $settings,$ip,$sid
  try {
   $proc=Start-Process (Join-Path $PSHOME 'powershell.exe') -Verb RunAs -ArgumentList $arguments -Wait -PassThru
  } catch {
   throw ('Не удалось запустить настройку с правами администратора. '+$_.Exception.Message)
  }
  Update-State
  if($proc.ExitCode -eq 2){return}
  if($proc.ExitCode -ne 0){throw ('Windows завершила настройку с кодом '+$proc.ExitCode+'. Проверьте разрешение на запуск PowerShell и повторите попытку.')}
  if(!(Test-Path -LiteralPath $flag)){throw 'Настройка завершилась без сохранения параметров локальной сети.'}
  $status.Text='Сеть настроена. Перезапустите Call Bridge и подтвердите доверие на устройствах.'
 }catch{Show-Error $_.Exception.Message}
})
$close.add_Click({$form.Close()})
try {
 Refresh-Addresses
 if($CheckStartup){Write-Output 'Call Bridge network wizard initialized'; return}
 [void]$form.ShowDialog()
}finally{
 $form.Dispose()
}
