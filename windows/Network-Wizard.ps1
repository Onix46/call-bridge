param([switch]$CheckStartup,[switch]$Automatic)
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
$null=Add-Label 'Выберите сеть, в которой находятся компьютер и телефон.' 24 65 500 45
$list=New-Object Windows.Forms.ComboBox
$list.DropDownStyle='DropDownList';$list.SetBounds(24,111,340,32);$form.Controls.Add($list)
$refresh=Add-Button 'Обновить' 380 107 145
$enable=Add-Button 'Подключить устройства' 24 170 245
$close=Add-Button 'Закрыть' 380 170 145
$trust=Add-Button 'Доверять на этом ПК' 24 230 245
$export=Add-Button 'Сохранить сертификат' 280 230 245
$status=Add-Label '' 24 300 500 120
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
 $ip=[string]$list.SelectedItem
 $saved=if(Test-Path $flag){Get-Content -Raw -LiteralPath $flag | ConvertFrom-Json}
 $script:directory=$data
 if($selected -and ($saved.tlsLayout -eq 'per-address' -or ($saved -and $saved.address -ne $ip))){
  $script:directory=Join-Path $data ('network-'+$ip)
 }
 $script:ca=Join-Path $script:directory 'callbridge-ca.cer'
 $script:ready=$false
 if($selected -and $saved.address -eq $ip -and $saved.networkPolicy -eq 'local-adapter-v2'){
  & $node (Join-Path $PSScriptRoot 'local-server\check-network.mjs') $directory $ip | Out-Null
  $script:ready=$LASTEXITCODE -eq 0
 }
 $enable.Enabled=$selected -and !$ready
 $trust.Enabled=$selected -and (Test-Path $ca)
 $export.Enabled=$trust.Enabled
 $status.Text=if($ready){'Локальная сеть подключена.'}elseif(!$selected){'Выберите адрес компьютера в локальной сети.'}else{'Call Bridge подготовит сертификат и настроит доступ с устройств в этой сети. Windows запросит подтверждение.'}
}
function Show-Error($message){[void][Windows.Forms.MessageBox]::Show($message,'Call Bridge','OK','Error')}
$list.add_SelectedIndexChanged({Update-State})
$refresh.add_Click({try{Refresh-Addresses}catch{Show-Error 'Не удалось получить список сетей.'}})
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
  $result=& $node (Join-Path $PSScriptRoot 'local-server\check-network.mjs') $directory $ip '--trust-root' 2>&1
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
  $enable.Enabled=$false
  $status.Text='Подготавливаем подключение…';$form.Refresh()
  & $node (Join-Path $PSScriptRoot 'local-server\check-network.mjs') $directory $ip | Out-Null
  if($LASTEXITCODE -ne 0){
   $directory=Join-Path $data ('network-'+$ip)
   if(!(Test-Path (Join-Path $directory 'tls-cert.pem'))){
    & $node (Join-Path $PSScriptRoot 'local-server\local-certificate.mjs') $directory $ip | Out-Null
    if($LASTEXITCODE -ne 0){throw 'Не удалось подготовить сертификат локальной сети.'}
   }
   & $node (Join-Path $PSScriptRoot 'local-server\check-network.mjs') $directory $ip | Out-Null
   if($LASTEXITCODE -ne 0){throw 'Windows не подтвердила сертификат выбранной сети.'}
  }
  $sid=[Security.Principal.WindowsIdentity]::GetCurrent().User.Value
  $arguments='-NoProfile -NonInteractive -ExecutionPolicy RemoteSigned -STA -File "{0}" -Action Enable -Address {1} -ExpectedSid {2} -Confirmed -ShowErrors' -f $settings,$ip,$sid
  if($directory -ne $data){$arguments+=' -AddressCertificate'}
  try {
   $proc=Start-Process (Join-Path $PSHOME 'powershell.exe') -Verb RunAs -ArgumentList $arguments -Wait -PassThru
  } catch {
   throw ('Не удалось запустить настройку с правами администратора. '+$_.Exception.Message)
  }
  Update-State
  if($proc.ExitCode -eq 2){return}
  if($proc.ExitCode -ne 0){throw ('Windows завершила настройку с кодом '+$proc.ExitCode+'. Проверьте разрешение на запуск PowerShell и повторите попытку.')}
  if(!(Test-Path -LiteralPath $flag)){throw 'Настройка завершилась без сохранения параметров локальной сети.'}
  try{
   $signal=[Threading.EventWaitHandle]::OpenExisting('Local\CallBridge.Network.Ready')
   try{[void]$signal.Set()}finally{$signal.Dispose()}
  }catch [Threading.WaitHandleCannotBeOpenedException]{}
  $trust.PerformClick()
  $status.Text='Сеть подключена. Откройте локальную панель Call Bridge для подключения телефона.'

 }catch{Show-Error $_.Exception.Message}finally{Update-State}
})
$close.add_Click({$form.Close()})
$wizardLock=[Threading.Mutex]::new($false,'Local\CallBridge.Network.Wizard')
try {
 try{$ownsWizard=$wizardLock.WaitOne(0)}catch [Threading.AbandonedMutexException]{$ownsWizard=$true}
 if(!$ownsWizard){return}
 Refresh-Addresses
 if($CheckStartup){Write-Output 'Call Bridge network wizard initialized'; return}
 if($Automatic -and ($ready -or !$list.Items.Count)){return}
 [void]$form.ShowDialog()
}finally{
 if($ownsWizard){$wizardLock.ReleaseMutex()}
 $wizardLock.Dispose()
 $form.Dispose()
}
