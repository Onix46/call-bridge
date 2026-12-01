<?php
declare(strict_types=1);
require_once __DIR__.'/PilotArtifacts.php';
require_once __DIR__.'/PilotPackages.php';
final class PilotImport {
 // Imports the exact approved ZIP, never extracts arbitrary paths.
 public static function archive(string $kind,string $archive,string $root):array {
  $a=PilotArtifacts::APPROVED[$kind]??null;
  if(!$a||is_link($archive)||!is_file($archive)||filesize($archive)!==$a['bytes']||!hash_equals($a['sha256'],hash_file('sha256',$archive)))throw new DomainException('Архив не совпадает с утвержденной сборкой CI.');
  if(!class_exists(ZipArchive::class))throw new RuntimeException('ZIP unavailable');
  if(is_link($root)||(!is_dir($root)&&!mkdir($root,0700))||!is_dir($root))throw new RuntimeException('Storage unavailable');
  $lock=fopen($root.'/import.lock','c');if(!$lock||!flock($lock,LOCK_EX))throw new RuntimeException('Storage locked');
  $tmp=null;$manifestTmp=null;$zip=new ZipArchive();$opened=false;
  try{
   if($zip->open($archive,ZipArchive::RDONLY)!==true)throw new DomainException('Некорректный архив.');
   $opened=true;
   $matches=[];
   for($i=0;$i<$zip->numFiles;$i++){
    $s=$zip->statIndex($i);if(!$s||$s['size']>250000000)throw new DomainException('Недопустимый размер файла.');
    $n=$s['name'];if(str_contains($n,'\\')||str_starts_with($n,'/')||in_array('..',explode('/',$n),true))throw new DomainException('Некорректный путь в архиве.');
    if($kind==='windows'&&preg_match('~(?:^|/)CallBridge-Setup-[0-9.]+-x64\.exe$~D',$n))$matches[]=$i;
    if($kind==='android'&&preg_match('~(?:^|/)app-debug\.apk$~D',$n))$matches[]=$i;
   }
   $tmp=tempnam($root,'incoming-');if(!$tmp)throw new RuntimeException('Storage unavailable');
   chmod($tmp,0600);
   if($kind==='widget'){if(!copy($archive,$tmp))throw new RuntimeException('Copy failed');}
   else{
    if(count($matches)!==1)throw new DomainException('Ожидаемый установщик не найден.');
    $s=$zip->statIndex($matches[0]);$in=$zip->getStream($s['name']);$out=fopen($tmp,'wb');
    if(!$in||!$out)throw new RuntimeException('Archive read failed');
    try{if(stream_copy_to_stream($in,$out,250000001)!==$s['size'])throw new RuntimeException('Incomplete archive');}finally{fclose($in);fclose($out);}
   }
   $hash=hash_file('sha256',$tmp);$bytes=filesize($tmp);if(!$hash||!$bytes||$bytes>250000000)throw new RuntimeException('Invalid package');
   $dest=$root.'/'.$hash.'-'.PilotPackages::TYPES[$kind][2];if(is_link($dest)||!rename($tmp,$dest))throw new RuntimeException('Install failed');$tmp=null;
   $manifest=$root.'/manifest.json';$m=[];
   if(is_link($manifest))throw new RuntimeException('Invalid manifest');
   if(is_file($manifest)){if(filesize($manifest)>16384)throw new RuntimeException('Invalid manifest');$m=json_decode((string)file_get_contents($manifest),true,8,JSON_THROW_ON_ERROR);if(!is_array($m))throw new RuntimeException('Invalid manifest');}
   $m[$kind]=['version'=>$a['version'],'commit'=>$a['commit'],'sha256'=>$hash,'bytes'=>$bytes];
   $manifestTmp=tempnam($root,'manifest-');if(!$manifestTmp)throw new RuntimeException('Storage unavailable');chmod($manifestTmp,0600);
   if(file_put_contents($manifestTmp,json_encode($m,JSON_THROW_ON_ERROR))===false||!rename($manifestTmp,$manifest))throw new RuntimeException('Manifest update failed');$manifestTmp=null;
   return $m[$kind];
  }finally{if($opened)$zip->close();if($tmp!==null&&is_file($tmp))unlink($tmp);if($manifestTmp!==null&&is_file($manifestTmp))unlink($manifestTmp);flock($lock,LOCK_UN);fclose($lock);}
 }
}
