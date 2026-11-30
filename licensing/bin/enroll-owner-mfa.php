<?php
declare(strict_types=1);
require __DIR__.'/../src/OwnerMfa.php';
if(PHP_SAPI!=='cli'||$argc!==2){exit("Usage: php enroll-owner-mfa.php ACCOUNT_UUID\n");}
$db=new PDO(getenv('CB_DB_DSN'),getenv('CB_DB_USER'),getenv('CB_DB_PASSWORD'),[PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION]);
$id=$argv[1];$secret=random_bytes(20);$nonce=random_bytes(SODIUM_CRYPTO_SECRETBOX_NONCEBYTES);
$blob=$nonce.sodium_crypto_secretbox($secret,$nonce,OwnerMfa::key());
$db->beginTransaction();
try{
 $q=$db->prepare('SELECT account_id FROM owner_admins WHERE account_id=? FOR UPDATE');$q->execute([$id]);if(!$q->fetchColumn())throw new RuntimeException('Owner role required');
 $q=$db->prepare('INSERT IGNORE INTO account_security(account_id) VALUES(?)');$q->execute([$id]);
 $q=$db->prepare('UPDATE account_security SET session_version=session_version+1 WHERE account_id=?');$q->execute([$id]);
 $q=$db->prepare('INSERT INTO owner_mfa(account_id,secret_cipher,last_counter) VALUES(?,?,-1) ON DUPLICATE KEY UPDATE secret_cipher=VALUES(secret_cipher),last_counter=-1');$q->execute([$id,$blob]);$db->commit();
 echo "Add manually to an authenticator (TOTP, SHA1, 6 digits, 30 seconds). Keep secret private.\n".OwnerMfa::base32($secret).PHP_EOL;
}catch(Throwable $e){if($db->inTransaction())$db->rollBack();throw $e;}
