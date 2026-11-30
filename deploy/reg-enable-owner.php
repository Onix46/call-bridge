<?php
declare(strict_types=1);
if(PHP_SAPI!=='cli'||$argc!==1)exit(1);
umask(0077);
$dir='/var/www/u3592131/data/callbridge-private';
require __DIR__.'/reg-host-config.php';
require __DIR__.'/../licensing/src/OwnerMfa.php';
try{
 cbHostConfig();
 foreach(['owner-mfa-key.txt','owner-totp-code.txt'] as $name){$f=$dir.'/'.$name;if(is_link($f)||!is_file($f)||(fileperms($f)&0077)!==0)throw new RuntimeException('Missing private input');}
 putenv('CB_MFA_KEY='.trim((string)file_get_contents($dir.'/owner-mfa-key.txt')));
 $db=new PDO(getenv('CB_DB_DSN'),getenv('CB_DB_USER'),getenv('CB_DB_PASSWORD'),[PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION]);
 if($db->query('SELECT DATABASE()')->fetchColumn()!=='u3592131_callbridge')throw new RuntimeException('Wrong database');
 $owners=$db->query('SELECT account_id FROM owner_admins')->fetchAll(PDO::FETCH_COLUMN);
 $code=trim((string)file_get_contents($dir.'/owner-totp-code.txt'));unlink($dir.'/owner-totp-code.txt');
 if(count($owners)!==1||!OwnerMfa::verify($db,$owners[0],$code))throw new RuntimeException('Invalid code');
 $marker=$dir.'/owner-enabled';if(is_link($marker)||file_exists($marker))throw new RuntimeException('Already enabled');
 $f=fopen($marker,'x');if(!$f)throw new RuntimeException('Cannot enable');fwrite($f,"1\n");fclose($f);
 if(is_file($dir.'/owner-totp-enrollment.txt')&&!is_link($dir.'/owner-totp-enrollment.txt'))unlink($dir.'/owner-totp-enrollment.txt');
 echo "OWNER ENABLED\n";
}catch(Throwable $e){fwrite(STDERR,"OWNER ENABLE FAILED; use a fresh authenticator code.\n");exit(1);}
