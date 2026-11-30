<?php
declare(strict_types=1);
require __DIR__.'/../src/OwnerMfa.php';
$secret='12345678901234567890';
foreach([59=>'287082',1111111109=>'081804',1111111111=>'050471',1234567890=>'005924',2000000000=>'279037',20000000000=>'353130'] as $time=>$expected){
 if(OwnerMfa::totp($secret,intdiv($time,30))!==$expected)throw new RuntimeException('TOTP vector failed');
}
if(OwnerMfa::base32('foobar')!=='MZXW6YTBOI')throw new RuntimeException('Base32 vector failed');
echo "TOTP vectors passed\n";
