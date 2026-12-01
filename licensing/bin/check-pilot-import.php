<?php
declare(strict_types=1);
require __DIR__.'/../src/PilotImport.php';
$f=tempnam(sys_get_temp_dir(),'cb-bad-');file_put_contents($f,'not approved');
try{foreach(['windows','android','widget','../secret'] as $kind){try{PilotImport::archive($kind,$f,sys_get_temp_dir().'/cb-never-create');throw new RuntimeException('Unapproved archive accepted');}catch(DomainException){}}echo "Pilot archive rejection OK\n";}finally{unlink($f);}
