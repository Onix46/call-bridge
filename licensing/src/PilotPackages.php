<?php
declare(strict_types=1);
require_once __DIR__.'/PilotArtifacts.php';

final class PilotPackages {
 public const TYPES=['windows'=>['Call Bridge Server','Windows x64','CallBridge-Setup.exe'],'android'=>['Call Bridge Android','Android 10+','CallBridge-Android.apk'],'widget'=>['Call Bridge Widget','Chrome / Edge / Яндекс Браузер','CallBridge-Widget.zip']];
 public function __construct(private string $root){}
 public function getApproved(string $kind):?array {
  $release=PilotArtifacts::APPROVED[$kind]??null;
  $package=$this->get($kind);
  if(!$release||!$package||$release['commit']!==$package['commit']||$release['version']!==$package['version'])return null;
  if($kind==='widget'&&($release['sha256']!==$package['sha256']||$release['bytes']!==$package['bytes']))return null;
  return $package;
 }
 public function openVerified(array $package) {
  $handle=@fopen($package['path'],'rb');
  if(!$handle)return null;
  $stat=fstat($handle);
  $context=hash_init('sha256');
  $count=hash_update_stream($context,$handle);
  $hash=hash_final($context);
  if(!$stat||$stat['size']!==$package['bytes']||$count!==$package['bytes']||!hash_equals($package['sha256'],$hash)||!rewind($handle)){
   fclose($handle);
   return null;
  }
  return $handle;
 }
 public function get(string $kind):?array {
  if(!isset(self::TYPES[$kind])||$this->root===''||is_link($this->root)||!is_dir($this->root))return null;
  $manifest=$this->root.'/manifest.json';
  if(is_link($manifest)||!is_file($manifest)||filesize($manifest)>16384)return null;
  try{$m=json_decode((string)file_get_contents($manifest),true,8,JSON_THROW_ON_ERROR);}catch(Throwable){return null;}
  $r=$m[$kind]??null;
  if(!is_array($r)||!is_string($r['version']??null)||!preg_match('/^[0-9]+\.[0-9]+\.[0-9]+$/D',$r['version'])||!is_string($r['commit']??null)||!preg_match('/^[0-9a-f]{40}$/D',$r['commit'])||!is_string($r['sha256']??null)||!preg_match('/^[0-9a-f]{64}$/D',$r['sha256'])||!is_int($r['bytes']??null)||$r['bytes']<1||$r['bytes']>250000000)return null;
  $file=$this->root.'/'.$r['sha256'].'-'.self::TYPES[$kind][2];
  if(is_link($file)||!is_file($file)||filesize($file)!==$r['bytes'])return null;
  return ['path'=>$file,'version'=>$r['version'],'commit'=>$r['commit'],'sha256'=>$r['sha256'],'bytes'=>$r['bytes'],'filename'=>self::TYPES[$kind][2]];
 }
}
