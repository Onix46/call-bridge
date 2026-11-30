<?php
declare(strict_types=1);
if(PHP_SAPI!=='cli'||$argc!==2){exit("Usage: php grant-owner.php ACCOUNT_UUID\n");}
$db=new PDO(getenv('CB_DB_DSN'),getenv('CB_DB_USER'),getenv('CB_DB_PASSWORD'),[PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION]);
$q=$db->prepare('INSERT INTO owner_admins(account_id) VALUES(?)');$q->execute([$argv[1]]);echo "Owner role granted.\n";
