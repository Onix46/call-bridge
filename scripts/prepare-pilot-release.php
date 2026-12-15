<?php
declare(strict_types=1);

if(PHP_SAPI!=='cli') {
 http_response_code(404);
 exit;
}
if($argc!==7&&$argc!==9) {
 fwrite(STDERR,"Usage: php scripts/prepare-pilot-release.php <source commit> <Windows EXE> <Android APK> <widget ZIP> <aapt executable> <new output directory> [<apksigner executable> <signing certificate SHA-256>]\n");
 exit(2);
}

require __DIR__.'/windows-version-info.php';

function localFile(string $path):string {
 $resolved=realpath($path);
 if(!$resolved||!is_file($resolved)||is_link($path))throw new RuntimeException('Invalid local file: '.basename($path));
 return $resolved;
}

function sourceSetting(string $path,string $pattern):string {
 $source=file_get_contents($path);
 if($source===false||!preg_match($pattern,$source,$matches))throw new RuntimeException('Setting missing in '.basename($path));
 return $matches[1];
}

function run(array $arguments):array {
 $command=proc_open($arguments,[['pipe','r'],['pipe','w'],['redirect',1]],$pipes);
 if(!$command)throw new RuntimeException('Cannot start '.basename($arguments[0]));
 fclose($pipes[0]);
 $output=stream_get_contents($pipes[1]);
 fclose($pipes[1]);
 return [proc_close($command),$output];
}

function verifyAndroid(string $apk,string $aapt,string $version,string $code,string $id):void {
 [$exit,$info]=run([$aapt,'dump','badging',$apk]);
 if($exit!==0||!is_string($info)||!preg_match("/^package: name='([^']+)' versionCode='([^']+)' versionName='([^']+)'/m",$info,$package)||
    [$package[1],$package[2],$package[3]]!==[$id,$code,$version]) {
  throw new RuntimeException('Android app identity or version does not match the checkout');
 }
}

function verifyAndroidSignature(string $apk,string $signer,string $fingerprint):void {
 if(!preg_match('/\A[0-9a-f]{64}\z/i',$fingerprint)) {
  throw new RuntimeException('Specify the Android signing certificate SHA-256 without separators');
 }
 [$exit,$report]=run([$signer,'verify','--print-certs',$apk]);
 if($exit!==0||!is_string($report)||
    preg_match_all('/^Signer #[0-9]+ certificate SHA-256 digest: ([0-9a-f]{64})\r?$/mi',$report,$digests)!==1||
    !hash_equals(strtolower($fingerprint),strtolower($digests[1][0]))) {
  throw new RuntimeException('Android release signature does not match the approved certificate');
 }
}

function verifyWidget(string $archive,string $source):void {
 $files=['manifest.json','popup.html','popup.css','popup.js','worker.js','widget.mjs','chat-read.mjs','icon.png'];
 $zip=new ZipArchive();
 if($zip->open($archive,ZipArchive::RDONLY)!==true)throw new RuntimeException('Invalid widget ZIP');
 try {
  if($zip->numFiles!==count($files))throw new RuntimeException('Unexpected files in the widget ZIP');
  foreach($files as $name) {
   $entry=$zip->statName($name);
   $path=$source.'/'.$name;
   if(!$entry||$entry['size']!==filesize($path)||$zip->getFromName($name)!==file_get_contents($path)) {
    throw new RuntimeException('Widget ZIP differs from the checkout: '.$name);
   }
  }
 } finally {
  $zip->close();
 }
}

function wrap(string $source,string $archive,string $member):void {
 $zip=new ZipArchive();
 if($zip->open($archive,ZipArchive::CREATE|ZipArchive::EXCL)!==true)throw new RuntimeException('Cannot create release archive');
 if(!$zip->addFile($source,$member)||!$zip->close())throw new RuntimeException('Cannot write release archive');
}

$temporary=null;
$exitCode=0;
try {
 [$commit,$windowsPath,$androidPath,$widgetPath,$aaptPath,$destination]=array_slice($argv,1,6);
 $androidMember=$argc===9?'app-release.apk':'app-debug.apk';
 if(!preg_match('/^[0-9a-f]{40}$/D',$commit))throw new RuntimeException('Specify the full source commit SHA');
 if(!class_exists(ZipArchive::class))throw new RuntimeException('PHP ZIP extension is required');
 $windows=localFile($windowsPath);
 $android=localFile($androidPath);
 $widget=localFile($widgetPath);
 $aapt=localFile($aaptPath);
 $repository=dirname(__DIR__);
 [$status,$head]=run(['git','-C',$repository,'rev-parse','--verify','HEAD']);
 if($status!==0||trim((string)$head)!==$commit)throw new RuntimeException('Check out the specified source commit first');
 [$status]=run(['git','-C',$repository,'diff','--quiet',$commit,'--','windows','android','extension','local-server']);
 if($status!==0)throw new RuntimeException('The checkout has local changes to release sources');
 $windowsVersion=sourceSetting($repository.'/windows/CallBridge.iss','/^AppVersion=([0-9]+\.[0-9]+\.[0-9]+)\r?$/m');
 $windowsProduct=sourceSetting($repository.'/windows/CallBridge.iss','/^AppName=([^\r\n]+)\r?$/m');
 $gradle=$repository.'/android/app/build.gradle';
 $androidVersion=sourceSetting($gradle,"/versionName '([0-9]+\.[0-9]+\.[0-9]+)'/");
 $androidCode=sourceSetting($gradle,'/versionCode ([0-9]+)/');
 $androidId=sourceSetting($gradle,"/applicationId '([a-z0-9.]+)'/");
 $widgetSource=$repository.'/extension';
 $widgetVersion=json_decode(file_get_contents($widgetSource.'/manifest.json'),true,8,JSON_THROW_ON_ERROR)['version'];

 if(basename($windows)!=='CallBridge-Setup-'.$windowsVersion.'-x64.exe') {
  throw new RuntimeException('Windows installer filename does not match the checkout version');
 }
 verifyWindowsVersionInfo($windows,$windowsProduct,$windowsVersion);
 verifyAndroid($android,$aapt,$androidVersion,$androidCode,$androidId);
 if($argc===9)verifyAndroidSignature($android,localFile($argv[7]),$argv[8]);
 if(file_exists($destination)||is_link($destination))throw new RuntimeException('Choose a new output directory');
 $parent=realpath(dirname($destination));
 if($parent===false||!is_dir($parent))throw new RuntimeException('Create the parent output directory first');
 $output=$parent.DIRECTORY_SEPARATOR.basename($destination);
 $stage=$parent.DIRECTORY_SEPARATOR.'.call-bridge-'.bin2hex(random_bytes(8));
 if(!mkdir($stage,0700))throw new RuntimeException('Cannot prepare the release directory');
 $temporary=$stage;
 wrap($windows,$temporary.'/windows.zip',basename($windows));
 wrap($android,$temporary.'/android.zip',$androidMember);
 if(!copy($widget,$temporary.'/widget.zip'))throw new RuntimeException('Cannot copy the widget ZIP');
 verifyWidget($temporary.'/widget.zip',$widgetSource);

 $records=[];
 foreach(['windows'=>$windowsVersion,'android'=>$androidVersion,'widget'=>$widgetVersion] as $kind=>$version) {
  $archive=$temporary.'/'.$kind.'.zip';
  $bytes=filesize($archive);
  $hash=hash_file('sha256',$archive);
  if(!$bytes||$bytes>250000000||!$hash)throw new RuntimeException('Release archive is too large or could not be verified');
  $records[$kind]=['commit'=>$commit,'version'=>$version,'bytes'=>$bytes,'sha256'=>$hash];
 }
 $review=json_encode($records,JSON_PRETTY_PRINT|JSON_THROW_ON_ERROR).PHP_EOL;
 if(file_put_contents($temporary.'/candidate.json',$review)!==strlen($review)||!rename($temporary,$output)) {
  throw new RuntimeException('Cannot save the release candidate');
 }
 $temporary=null;
 echo $review;
} catch(Throwable $error) {
 fwrite(STDERR,$error->getMessage().PHP_EOL);
 $exitCode=1;
} finally {
 if($temporary!==null&&is_dir($temporary)) {
  foreach(new FilesystemIterator($temporary) as $entry)unlink($entry->getPathname());
  rmdir($temporary);
 }
}
exit($exitCode);
