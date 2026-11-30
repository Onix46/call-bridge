<?php
declare(strict_types=1);
// CLI only; never prints configuration values or changes the database.
if(PHP_SAPI!=='cli'){http_response_code(404);exit;}
$ok=true;
function check(string $label,bool $passed): void {global $ok;echo ($passed?'OK ':'FAIL ').$label.PHP_EOL;if(!$passed)$ok=false;}
check('PHP >= 8.2',PHP_VERSION_ID>=80200);
check('PDO MySQL',extension_loaded('pdo_mysql'));
check('Sodium',extension_loaded('sodium'));
foreach(['CB_DB_DSN','CB_DB_USER','CB_DB_PASSWORD','CB_SIGNING_KEY'] as $name)check($name.' configured',is_string(getenv($name))&&getenv($name)!=='');
$key=base64_decode(getenv('CB_SIGNING_KEY')?:'',true);
check('Ed25519 secret length',defined('SODIUM_CRYPTO_SIGN_SECRETKEYBYTES')&&is_string($key)&&strlen($key)===SODIUM_CRYPTO_SIGN_SECRETKEYBYTES);
check('Test billing disabled',getenv('CB_BILLING_TEST_ENABLED')!=='1');
if(extension_loaded('pdo_mysql')&&getenv('CB_DB_DSN')&&getenv('CB_DB_USER')){
 try{$db=new PDO(getenv('CB_DB_DSN'),getenv('CB_DB_USER'),getenv('CB_DB_PASSWORD')?:'',[PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION]);$db->query('SELECT 1');check('Database connection',true);}catch(Throwable $e){check('Database connection',false);}
}else check('Database connection',false);
exit($ok?0:1);
