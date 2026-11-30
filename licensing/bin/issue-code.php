<?php
declare(strict_types=1);
if(PHP_SAPI!=='cli'||$argc!==2){exit("Usage: php issue-code.php ACCOUNT_UUID\n");}
$db=new PDO(getenv('CB_DB_DSN'),getenv('CB_DB_USER'),getenv('CB_DB_PASSWORD'),[PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION]);
$code=bin2hex(random_bytes(32));
$q=$db->prepare('INSERT INTO activation_codes(code_hash,account_id,expires_at) VALUES(?,?,?)');
$q->execute([hash('sha256',$code),$argv[1],time()+600]);echo $code.PHP_EOL;
