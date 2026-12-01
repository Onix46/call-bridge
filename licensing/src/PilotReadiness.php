<?php
declare(strict_types=1);
final class PilotReadiness {
 public static function bytes(string $value):int {
  $value=trim($value);if($value==='-1')return PHP_INT_MAX;
  if(!preg_match('/^([0-9]+)\s*([KMG]?)$/iD',$value,$m))return 0;
  $n=(int)$m[1];$scale=match(strtoupper($m[2])){'K'=>1024,'M'=>1048576,'G'=>1073741824,default=>1};
  return $n>intdiv(PHP_INT_MAX,$scale)?PHP_INT_MAX:$n*$scale;
 }
 public static function check(string $root):array {
  $upload=self::bytes((string)ini_get('upload_max_filesize'));
  $post=self::bytes((string)ini_get('post_max_size'));if($post===0&&trim((string)ini_get('post_max_size'))==='0')$post=PHP_INT_MAX;
  $parent=dirname($root);
  return ['zip'=>class_exists(ZipArchive::class),'uploads'=>filter_var(ini_get('file_uploads'),FILTER_VALIDATE_BOOLEAN),'limit'=>min($upload,max(0,$post-65536)),'storage'=>$root!==''&&is_dir($parent)&&!is_link($parent)&&!is_link($root)&&(is_dir($root)?is_writable($root):is_writable($parent))];
 }
}
