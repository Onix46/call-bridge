<?php
declare(strict_types=1);
require __DIR__.'/../src/OwnerPrice.php';
foreach(['1'=>100,'123.45'=>12345,'0,01'=>1,'1000000'=>100000000,'9.5'=>950] as $input=>$expected){if(ownerPriceKopecks((string)$input)!==$expected)exit(1);}
foreach(['0','-1','1e3','1.001','1000000.01','',[],null] as $bad){try{ownerPriceKopecks($bad);exit(1);}catch(DomainException $e){}}
echo "Owner price checks OK\n";
