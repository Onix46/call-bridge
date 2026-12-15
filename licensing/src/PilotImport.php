<?php
declare(strict_types=1);
require_once __DIR__.'/PilotArtifacts.php';
require_once __DIR__.'/PilotPackages.php';

final class PilotImport {
 public static function archive(string $kind,string $archive,string $root):array {
  return self::import([$kind=>$archive],$root)[$kind];
 }

 public static function release(string $commit,array $archives,string $root):array {
  $kinds=array_keys(PilotPackages::TYPES);
  if(!preg_match('/^[0-9a-f]{40}$/D',$commit)||count($archives)!==count($kinds)||array_diff($kinds,array_keys($archives))) {
   throw new DomainException('Укажите полный SHA и все три архива.');
  }
  foreach($kinds as $kind) {
   if((PilotArtifacts::APPROVED[$kind]['commit']??null)!==$commit) {
    throw new DomainException('Все три архива должны быть утверждены для указанного коммита.');
   }
  }
  return self::import($archives,$root);
 }

 private static function matches(string $path,array $approved):bool {
  clearstatcache(true,$path);
  if(is_link($path)||!is_file($path)||filesize($path)!==$approved['bytes'])return false;
  $hash=hash_file('sha256',$path);
  return is_string($hash)&&hash_equals($approved['sha256'],$hash);
 }

 private static function import(array $archives,string $root):array {
  foreach($archives as $kind=>$source) {
   $approved=PilotArtifacts::APPROVED[$kind]??null;
   if(!$approved||!is_string($source)||!self::matches($source,$approved)) {
    throw new DomainException('Архив не совпадает с утвержденной сборкой.');
   }
  }
  if(!class_exists(ZipArchive::class))throw new RuntimeException('ZIP unavailable');
  if($root===''||is_link($root)||(!is_dir($root)&&!mkdir($root,0700))||!is_dir($root))throw new RuntimeException('Storage unavailable');
  $lockPath=$root.'/import.lock';
  if(is_link($lockPath)||!($lock=fopen($lockPath,'c')))throw new RuntimeException('Storage locked');
  $temporary=[];
  $installed=[];
  try {
   if(!flock($lock,LOCK_EX))throw new RuntimeException('Storage locked');
   $manifest=$root.'/manifest.json';
   $catalog=self::readManifest($manifest);
   $packages=[];
   foreach($archives as $kind=>$source) {
    $approved=PilotArtifacts::APPROVED[$kind];
    $copy=$temporary[]=self::temporary($root);
    $payload=$temporary[]=self::temporary($root);
    self::copyApproved($source,$copy,$approved);
    self::extract($kind,$copy,$payload);

    $hash=hash_file('sha256',$payload);
    $bytes=filesize($payload);
    if(!$hash||!$bytes||$bytes>250000000)throw new RuntimeException('Invalid package');
    $packages[$kind]=['version'=>$approved['version'],'commit'=>$approved['commit'],'sha256'=>$hash,'bytes'=>$bytes];
    $destination=$root.'/'.$hash.'-'.PilotPackages::TYPES[$kind][2];
    if(is_link($destination))throw new RuntimeException('Invalid package destination');
    $alreadyExists=is_file($destination);
    if(!rename($payload,$destination))throw new RuntimeException('Install failed');
    if(!$alreadyExists)$installed[]=$destination;
   }
   $manifestTmp=$temporary[]=self::temporary($root);
   $json=json_encode(array_replace($catalog,$packages),JSON_THROW_ON_ERROR);
   if(file_put_contents($manifestTmp,$json)!==strlen($json)||!rename($manifestTmp,$manifest)) {
    throw new RuntimeException('Manifest update failed');
   }
   $installed=[];
   return $packages;
  } finally {
   foreach(array_merge($temporary,$installed) as $path)if(is_file($path))unlink($path);
   flock($lock,LOCK_UN);
   fclose($lock);
  }
 }

 private static function readManifest(string $path):array {
  if(is_link($path))throw new RuntimeException('Invalid manifest');
  if(!is_file($path))return [];
  if(filesize($path)>16384)throw new RuntimeException('Invalid manifest');
  $catalog=json_decode((string)file_get_contents($path),true,8,JSON_THROW_ON_ERROR);
  if(!is_array($catalog))throw new RuntimeException('Invalid manifest');
  return $catalog;
 }

 private static function temporary(string $root):string {
  $path=tempnam($root,'incoming-');
  if(!$path)throw new RuntimeException('Storage unavailable');
  if(dirname($path)!==realpath($root)||!chmod($path,0600)) {
   unlink($path);
   throw new RuntimeException('Storage unavailable');
  }
  return $path;
 }

 private static function copyApproved(string $source,string $copy,array $approved):void {
  $input=fopen($source,'rb');
  if(!$input)throw new RuntimeException('Archive read failed');
  try {
   self::writeStream($input,$copy,$approved['bytes']);
  } finally {
   fclose($input);
  }
  if(!self::matches($copy,$approved))throw new DomainException('Архив изменился во время импорта.');
 }

 private static function writeStream($input,string $path,int $bytes):void {
  $output=fopen($path,'wb');
  if(!$output)throw new RuntimeException('Storage unavailable');
  try {
   if(stream_copy_to_stream($input,$output,$bytes+1)!==$bytes)throw new RuntimeException('Incomplete archive');
  } finally {
   fclose($output);
  }
 }

 private static function extract(string $kind,string $archive,string $payload):void {
  $zip=new ZipArchive();
  if($zip->open($archive,ZipArchive::RDONLY)!==true)throw new DomainException('Некорректный архив.');
  try {
   $matches=[];
   for($i=0;$i<$zip->numFiles;$i++) {
    $entry=$zip->statIndex($i);
    if(!$entry||$entry['size']>250000000)throw new DomainException('Недопустимый размер файла.');
    $name=$entry['name'];
    if(str_contains($name,'\\')||str_starts_with($name,'/')||in_array('..',explode('/',$name),true)) {
     throw new DomainException('Некорректный путь в архиве.');
    }
    if(($kind==='windows'&&preg_match('~(?:^|/)CallBridge-Setup-[0-9.]+-x64\.exe$~D',$name))||
       ($kind==='android'&&preg_match('~(?:^|/)app-(?:debug|release)\.apk$~D',$name)))$matches[]=$entry;
   }
   if($kind==='widget') {
    if(!copy($archive,$payload))throw new RuntimeException('Copy failed');
    return;
   }
   if(count($matches)!==1)throw new DomainException('Ожидаемый установщик не найден.');
   $entry=$matches[0];
   $input=$zip->getStream($entry['name']);
   if(!$input)throw new RuntimeException('Archive read failed');
   try {
    self::writeStream($input,$payload,$entry['size']);
   } finally {
    fclose($input);
   }
  } finally {
   $zip->close();
  }
 }
}
