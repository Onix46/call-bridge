<?php
declare(strict_types=1);
require __DIR__.'/../src/BillingService.php';
if(PHP_SAPI!=='cli'||$argc!==5||!ctype_digit($argv[4])){exit("Usage: php confirm-test-payment.php ORDER_ID EVENT_ID PAYMENT_ID AMOUNT_KOPECKS\n");}
$db=new PDO(getenv('CB_DB_DSN'),getenv('CB_DB_USER'),getenv('CB_DB_PASSWORD'),[PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION,PDO::ATTR_EMULATE_PREPARES=>false]);
echo (new BillingService($db))->confirmTest($argv[1],$argv[2],$argv[3],(int)$argv[4],'RUB').PHP_EOL;
