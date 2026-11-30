<?php
declare(strict_types=1);
// Local, one-time owner enrollment. No web endpoint or remote command channel.
if(PHP_SAPI!=='cli'||$argc!==1||get_current_user()===''){exit(1);}
umask(0077);
$dir='/var/www/u3592131/data/callbridge-private';
require __DIR__.'/reg-host-config.php';
require __DIR__.'/../licensing/src/OwnerMfa.php';
function readPrivate(string $path):string {
 if(is_link($path)||!is_file($path)||(fileperms($path)&0077)!==0)throw new RuntimeException('Private input missing');
 $s=file_get_contents($path);if(!is_string($s))throw new RuntimeException('Private input unreadable');
 return rtrim($s,"\r\n");
}
$db=null;
try{
 cbHostConfig();
 $email=strtolower(trim(readPrivate($dir.'/owner-email.txt')));
 $password=readPrivate($dir.'/owner-password.txt');
 if(!filter_var($email,FILTER_VALIDATE_EMAIL)||strlen($email)>254||strlen($password)<16||strlen($password)>72)throw new RuntimeException('Invalid input');
 $db=new PDO(getenv('CB_DB_DSN'),getenv('CB_DB_USER'),getenv('CB_DB_PASSWORD'),[PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION,PDO::ATTR_EMULATE_PREPARES=>false]);
 if($db->query('SELECT DATABASE()')->fetchColumn()!=='u3592131_callbridge')throw new RuntimeException('Wrong database');
 if((int)$db->query('SELECT COUNT(*) FROM owner_admins')->fetchColumn()!==0)throw new RuntimeException('Owner already enrolled');
 if(file_exists($dir.'/owner-enabled')||is_link($dir.'/owner-enabled')||file_exists($dir.'/owner-mfa-key.txt')||is_link($dir.'/owner-mfa-key.txt'))throw new RuntimeException('Existing enrollment files');
 $key=random_bytes(SODIUM_CRYPTO_SECRETBOX_KEYBYTES);$secret=random_bytes(20);$nonce=random_bytes(SODIUM_CRYPTO_SECRETBOX_NONCEBYTES);
 $cipher=$nonce.sodium_crypto_secretbox($secret,$nonce,$key);
 $b=random_bytes(16);$b[6]=chr((ord($b[6])&15)|64);$b[8]=chr((ord($b[8])&63)|128);$x=bin2hex($b);$id=substr($x,0,8).'-'.substr($x,8,4).'-'.substr($x,12,4).'-'.substr($x,16,4).'-'.substr($x,20);
 $f=fopen($dir.'/owner-mfa-key.txt','x');if(!$f)throw new RuntimeException('Key already exists');if(fwrite($f,base64_encode($key))!==44){fclose($f);throw new RuntimeException('Key write failed');}fclose($f);
 $db->beginTransaction();
 $q=$db->prepare('INSERT INTO accounts(id,email,password_hash) VALUES(?,?,?)');$q->execute([$id,$email,password_hash($password,PASSWORD_DEFAULT)]);
 $q=$db->prepare('INSERT INTO subscriptions(account_id,seat_limit,valid_until) VALUES(?,0,0)');$q->execute([$id]);
 // Explicit operator provisioning: not a claim that email delivery was verified.
 $q=$db->prepare('INSERT INTO account_security(account_id,verified_at) VALUES(?,?)');$q->execute([$id,time()]);
 $q=$db->prepare('INSERT INTO owner_admins(account_id) VALUES(?)');$q->execute([$id]);
 $q=$db->prepare('INSERT INTO owner_mfa(account_id,secret_cipher,last_counter) VALUES(?,?,-1)');$q->execute([$id,$cipher]);
 $db->commit();
 // Enrollment material remains on host. Operator opens it privately and removes it after setup.
 $f=fopen($dir.'/owner-totp-enrollment.txt','x');if(!$f)throw new RuntimeException('Enrollment output exists');
 fwrite($f,OwnerMfa::base32($secret).PHP_EOL);fclose($f);
 unlink($dir.'/owner-password.txt');unlink($dir.'/owner-email.txt');
 echo "OWNER ENROLLED; MFA setup required before enabling access.\n";
}catch(Throwable $e){if($db instanceof PDO&&$db->inTransaction())$db->rollBack();fwrite(STDERR,"OWNER SETUP FAILED; no secrets printed. Inspect private setup state before retry.\n");exit(1);}
