param([Parameter(Mandatory=$true)][string]$Address,[Parameter(Mandatory=$true)][string]$Data)
$ErrorActionPreference='Stop'
if($PSVersionTable.PSVersion.Major -lt 7){throw 'Requires PowerShell 7; use the existing enterprise certificate option instead.'}
if($Address -notmatch '^(10\.|192\.168\.|172\.(1[6-9]|2[0-9]|3[01])\.)' -or !(Get-NetIPAddress -AddressFamily IPv4 -IPAddress $Address -ErrorAction SilentlyContinue)){throw 'Выберите локальный IP этого компьютера.'}
$Data=[IO.Path]::GetFullPath($Data)
if($Data -ne [IO.Path]::GetFullPath((Join-Path $env:LOCALAPPDATA 'CallBridge'))){throw 'Недопустимая папка данных.'}
$names=@('tls-cert.pem','tls-key.pem','callbridge-ca.cer')
foreach($n in $names){if(Test-Path (Join-Path $Data $n)){throw 'Существующие сертификаты не изменены.'}}
$rootKey=[Security.Cryptography.RSA]::Create(3072)
$leafKey=[Security.Cryptography.RSA]::Create(2048)
$root=$null;$leaf=$null;$written=@()
try{
 $hash=[Security.Cryptography.HashAlgorithmName]::SHA256
 $padding=[Security.Cryptography.RSASignaturePadding]::Pkcs1
 $now=[DateTimeOffset]::UtcNow
 $rootReq=[Security.Cryptography.X509Certificates.CertificateRequest]::new('CN=Call Bridge Local '+[Guid]::NewGuid().ToString('N'),$rootKey,$hash,$padding)
 $rootReq.CertificateExtensions.Add([Security.Cryptography.X509Certificates.X509BasicConstraintsExtension]::new($true,$true,0,$true))
 $rootReq.CertificateExtensions.Add([Security.Cryptography.X509Certificates.X509KeyUsageExtension]::new([Security.Cryptography.X509Certificates.X509KeyUsageFlags]::KeyCertSign,$true))
 $rootReq.CertificateExtensions.Add([Security.Cryptography.X509Certificates.X509SubjectKeyIdentifierExtension]::new($rootReq.PublicKey,$false))
 $root=$rootReq.CreateSelfSigned($now.AddMinutes(-5),$now.AddYears(2))
 $leafReq=[Security.Cryptography.X509Certificates.CertificateRequest]::new("CN=$Address",$leafKey,$hash,$padding)
 $leafReq.CertificateExtensions.Add([Security.Cryptography.X509Certificates.X509BasicConstraintsExtension]::new($false,$false,0,$true))
 $leafReq.CertificateExtensions.Add([Security.Cryptography.X509Certificates.X509KeyUsageExtension]::new([Security.Cryptography.X509Certificates.X509KeyUsageFlags]::DigitalSignature -bor [Security.Cryptography.X509Certificates.X509KeyUsageFlags]::KeyEncipherment,$true))
 $oids=[Security.Cryptography.OidCollection]::new()
 [void]$oids.Add([Security.Cryptography.Oid]::new('1.3.6.1.5.5.7.3.1'))
 $leafReq.CertificateExtensions.Add([Security.Cryptography.X509Certificates.X509EnhancedKeyUsageExtension]::new($oids,$false))
 $san=[Security.Cryptography.X509Certificates.SubjectAlternativeNameBuilder]::new()
 $san.AddIpAddress([Net.IPAddress]::Parse($Address))
 $leafReq.CertificateExtensions.Add($san.Build())
 $serial=[byte[]]::new(16);[Security.Cryptography.RandomNumberGenerator]::Fill($serial)
 $serial[0]=$serial[0] -band 127
 $leaf=$leafReq.Create($root,$now.AddMinutes(-5),$now.AddDays(365),$serial)
 $content=@($leaf.ExportCertificatePem(),$leafKey.ExportPkcs8PrivateKeyPem(),$root.Export([Security.Cryptography.X509Certificates.X509ContentType]::Cert))
 for($i=0;$i -lt $names.Count;$i++){
  $path=Join-Path $Data $names[$i]
  $bytes=if($i -eq 2){[byte[]]$content[$i]}else{[Text.Encoding]::ASCII.GetBytes([string]$content[$i])}
  $stream=[IO.File]::Open($path,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None)
  $written+=$path
  try{$stream.Write($bytes,0,$bytes.Length)}finally{$stream.Dispose()}
 }
 Write-Host ('Сертификат создан. SHA256 CA: '+$root.GetCertHashString($hash))
 Write-Host 'Доверие на устройствах необходимо подтвердить отдельно. Корневой закрытый ключ не сохранён.'
}catch{foreach($path in $written){Remove-Item -LiteralPath $path -Force -ErrorAction SilentlyContinue};throw}
finally{if($leaf){$leaf.Dispose()};if($root){$root.Dispose()};$leafKey.Dispose();$rootKey.Dispose()}
