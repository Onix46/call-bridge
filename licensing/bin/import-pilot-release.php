<?php
declare(strict_types=1);
if(PHP_SAPI!=='cli') {
 http_response_code(404);
 exit;
}
if($argc!==6) {
 fwrite(STDERR,"Usage: php licensing/bin/import-pilot-release.php <approved commit> <private packages dir> <Windows ZIP> <Android ZIP> <widget ZIP>\n");
 exit(2);
}
require __DIR__.'/../src/PilotImport.php';
try {
 [$commit,$root,$windows,$android,$widget]=array_slice($argv,1);
 $packages=PilotImport::release($commit,['windows'=>$windows,'android'=>$android,'widget'=>$widget],$root);
 echo json_encode($packages,JSON_PRETTY_PRINT|JSON_THROW_ON_ERROR),PHP_EOL;
} catch(DomainException $error) {
 fwrite(STDERR,$error->getMessage().PHP_EOL);
 exit(1);
} catch(Throwable) {
 fwrite(STDERR,"Package import failed. The previous manifest remains active.\n");
 exit(1);
}
