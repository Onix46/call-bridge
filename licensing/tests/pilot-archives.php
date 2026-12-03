<?php
declare(strict_types=1);

if (PHP_SAPI !== 'cli' || $argc !== 4) {
 throw new RuntimeException('Usage: php licensing/tests/pilot-archives.php <Windows ZIP> <Android ZIP> <widget ZIP>');
}
require __DIR__.'/../src/PilotImport.php';

$root = sys_get_temp_dir().'/cb-approved-'.bin2hex(random_bytes(8));
mkdir($root,0700);
try {
 $catalog = new PilotPackages($root);
 $sources = array_combine(['windows','android','widget'],array_slice($argv,1));
 foreach ($sources as $kind=>$source) {
  $original = PilotArtifacts::APPROVED[$kind];
  PilotImport::archive($kind,$source,$root);
  $package = $catalog->getApproved($kind);
  $file = $package ? $catalog->openVerified($package) : null;
  if (!$file || $package['version'] !== $original['version']) throw new RuntimeException('Missing or invalid package: '.$kind);
  $magic = fread($file,4);
  fclose($file);
  if ($kind === 'windows' && !str_starts_with($magic,'MZ')) throw new RuntimeException('Expected an EXE');
  if ($kind !== 'windows') {
   $zip = new ZipArchive();
   if ($zip->open($package['path'],ZipArchive::RDONLY) !== true) throw new RuntimeException('Expected a valid APK or ZIP');
   $manifest = $zip->getFromName($kind === 'widget' ? 'manifest.json' : 'AndroidManifest.xml');
   $zip->close();
   if (!$manifest) throw new RuntimeException('Missing package manifest: '.$kind);
   if ($kind === 'widget') {
    $metadata = json_decode($manifest,true,8,JSON_THROW_ON_ERROR);
    if ($metadata['version'] !== $original['version'] || $package['sha256'] !== $original['sha256']) {
     throw new RuntimeException('Widget version or archive digest changed');
    }
   }
  }
  printf("PASS: approved %s %s imports and provides %s (%d bytes)\n",
   $kind,$package['version'],$package['filename'],$package['bytes']);
 }
 $before = file_get_contents($root.'/manifest.json');
 $badArchive = $root.'/invalid.zip';
 file_put_contents($badArchive,'synthetic invalid archive');
 try {
  PilotImport::archive('widget',$badArchive,$root);
  throw new RuntimeException('Invalid replacement unexpectedly accepted');
 } catch (DomainException $error) {
  if ($before !== file_get_contents($root.'/manifest.json') || !$catalog->getApproved('widget')) {
   throw new RuntimeException('Invalid replacement changed the existing catalog',0,$error);
  }
  echo "PASS: invalid replacement preserves the existing catalog\n";
 }
} finally {
 foreach (new FilesystemIterator($root) as $file) unlink($file->getPathname());
 rmdir($root);
}
