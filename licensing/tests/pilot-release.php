<?php
declare(strict_types=1);
if(PHP_SAPI!=='cli')exit(1);

function check(bool $ok,string $label):void {
 if(!$ok)throw new RuntimeException($label);
 echo "PASS: $label\n";
}
function fails(callable $run):void {
 try { $run(); } catch(DomainException) { return; }
 throw new RuntimeException('Invalid release was accepted');
}
function makeArchive(string $path,string $name,string $bytes):void {
 $archive=new ZipArchive();
 if($archive->open($path,ZipArchive::CREATE|ZipArchive::OVERWRITE)!==true||
    !$archive->addFromString($name,$bytes)||!$archive->close())throw new RuntimeException('Fixture creation failed');
}
function child(string ...$args):array {
 $process=proc_open([PHP_BINARY,...$args],[['pipe','r'],['pipe','w'],['pipe','w']],$pipes);
 if(!$process)throw new RuntimeException('Fixture process failed');
 fclose($pipes[0]);
 $out=stream_get_contents($pipes[1]);
 $err=stream_get_contents($pipes[2]);
 fclose($pipes[1]);
 fclose($pipes[2]);
 return [proc_close($process),$out,$err];
}

$fixture=sys_get_temp_dir().'/cb-pilot-'.bin2hex(random_bytes(8));
mkdir($fixture,0700);
try {
 $source=__DIR__.'/../src/';
 mkdir($fixture.'/src',0700);
 mkdir($fixture.'/bin',0700);
 foreach(['PilotImport.php','PilotPackages.php'] as $name)copy($source.$name,$fixture.'/src/'.$name);
 copy(__DIR__.'/../bin/import-pilot-release.php',$fixture.'/bin/import-pilot-release.php');
 $commit=str_repeat('a',40);
 $previous=str_repeat('b',40);
 $archives=['windows'=>$fixture.'/windows.zip','android'=>$fixture.'/android.zip','widget'=>$fixture.'/widget.zip'];
 makeArchive($archives['windows'],'CallBridge-Setup-0.57.0-x64.exe','MZ synthetic Windows payload');
 makeArchive($archives['android'],'app-release.apk','synthetic Android release payload');
 makeArchive($archives['widget'],'manifest.json','{"manifest_version":3,"version":"0.57.0"}');
 $approved=[];
 foreach($archives as $kind=>$path) {
  $approved[$kind]=['commit'=>$commit,'version'=>'0.57.0','bytes'=>filesize($path),'sha256'=>hash_file('sha256',$path)];
 }
 $approvedClass=$fixture.'/src/PilotArtifacts.php';
 file_put_contents($approvedClass,'<?php final class PilotArtifacts { public const APPROVED='.var_export($approved,true).'; }');
 require $fixture.'/src/PilotImport.php';
 $catalogDir=$fixture.'/catalog';
 $bin=$fixture.'/bin/import-pilot-release.php';
 $rejected=array_replace($archives,['widget'=>$fixture.'/missing.zip']);
 fails(fn()=>PilotImport::release($previous,$archives,$catalogDir));
 fails(fn()=>PilotImport::release($commit,array_intersect_key($archives,['windows'=>true]),$catalogDir));
 fails(fn()=>PilotImport::release($commit,$rejected,$catalogDir));
 check(!file_exists($catalogDir),'wrong commit, partial set and wrong file leave storage untouched');
 $legacy=$fixture.'/legacy';
 $imported=PilotImport::archive('widget',$archives['widget'],$legacy);
 check($imported['commit']===$commit&&(new PilotPackages($legacy))->getApproved('widget')!==null,
  'individual import remains available for a pilot update');

 [$exit,$out,$err]=child($bin,$commit,$catalogDir,...array_values($archives));
 check($exit===0&&count(json_decode($out,true,8,JSON_THROW_ON_ERROR))===3,'CLI imports a full approved set');
 $catalog=new PilotPackages($catalogDir);
 foreach($archives as $kind=>$unused) {
  $package=$catalog->getApproved($kind);
  $stream=$package?$catalog->openVerified($package):null;
  check(is_resource($stream)&&$package['commit']===$commit,'catalog serves the verified '.$kind.' package');
  fclose($stream);
 }
 $before=file_get_contents($catalogDir.'/manifest.json');
 $files=scandir($catalogDir);

 // Change the approved widget fixture to an invalid ZIP to force failure after the earlier products have been staged.
 makeArchive($archives['windows'],'CallBridge-Setup-0.57.0-x64.exe','MZ changed synthetic payload');
 file_put_contents($archives['widget'],'synthetic invalid ZIP');
 foreach($archives as $kind=>$path) {
  clearstatcache(true,$path);
  $approved[$kind]['bytes']=filesize($path);
  $approved[$kind]['sha256']=hash_file('sha256',$path);
 }
 file_put_contents($approvedClass,'<?php final class PilotArtifacts { public const APPROVED='.var_export($approved,true).'; }');
 [$exit,$out,$err]=child($bin,$commit,$catalogDir,...array_values($archives));
 check($exit===1&&str_contains($err,'Некорректный архив')&&file_get_contents($catalogDir.'/manifest.json')===$before&&scandir($catalogDir)===$files,
  'failed third archive preserves the previous manifest and removes staged outputs');

 $approved['widget']['commit']=$previous;
 file_put_contents($approvedClass,'<?php final class PilotArtifacts { public const APPROVED='.var_export($approved,true).'; }');
 [$exit,$out,$err]=child($bin,$commit,$catalogDir,...array_values($archives));
 check($exit===1&&str_contains($err,'указанного коммита')&&file_get_contents($catalogDir.'/manifest.json')===$before,
  'release rejects archives approved for different commits');
} finally {
 $iterator=new RecursiveIteratorIterator(new RecursiveDirectoryIterator($fixture,FilesystemIterator::SKIP_DOTS),RecursiveIteratorIterator::CHILD_FIRST);
 foreach($iterator as $entry) {
  if($entry->isDir())rmdir($entry->getPathname());
  else unlink($entry->getPathname());
 }
 rmdir($fixture);
}
