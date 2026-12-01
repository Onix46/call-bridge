<?php
declare(strict_types=1);
// CLI only. Creates a synthetic account, never uses a real customer's subscription.
if(PHP_SAPI!=='cli')exit(1);
require __DIR__.'/../src/LeaseService.php';
require __DIR__.'/../src/ActivationService.php';
if(getenv('CB_LICENSE_SMOKE')!=='1')exit("Explicit CB_LICENSE_SMOKE=1 required\n");
function smokeUuid():string{$x=bin2hex(random_bytes(16));return substr($x,0,8).'-'.substr($x,8,4).'-4'.substr($x,13,3).'-8'.substr($x,17,3).'-'.substr($x,20);}
function check(bool $ok):void{if(!$ok)throw new RuntimeException('License smoke assertion failed');}
function denied(callable $fn):void{try{$fn();}catch(DomainException){return;}throw new RuntimeException('Expected denial');}
$db=null;$created=false;$id=smokeUuid();$code=bin2hex(random_bytes(32));$failed=false;
try{
 $db=new PDO(getenv('CB_DB_DSN'),getenv('CB_DB_USER'),getenv('CB_DB_PASSWORD'),[PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION,PDO::ATTR_EMULATE_PREPARES=>false]);
 $key=base64_decode(getenv('CB_SIGNING_KEY')?:'',true);check(is_string($key)&&strlen($key)===SODIUM_CRYPTO_SIGN_SECRETKEYBYTES);
 $db->beginTransaction();
 $db->prepare('INSERT INTO accounts(id,email,password_hash) VALUES(?,?,?)')->execute([$id,'smoke-'.$id.'@example.invalid',password_hash(bin2hex(random_bytes(32)),PASSWORD_DEFAULT)]);
 $db->prepare('INSERT INTO subscriptions(account_id,seat_limit,valid_until) VALUES(?,1,?)')->execute([$id,time()+600]);
 $db->prepare('INSERT INTO account_security(account_id,verified_at) VALUES(?,?)')->execute([$id,time()]);
 $db->prepare('INSERT INTO activation_codes(code_hash,account_id,expires_at) VALUES(?,?,?)')->execute([hash('sha256',$code),$id,time()+300]);
 $db->commit();$created=true;
 $activation=new ActivationService($db);$lease=new LeaseService($db,$key);$seat=smokeUuid();
 $db->prepare('UPDATE subscriptions SET valid_until=0 WHERE account_id=?')->execute([$id]);denied(fn()=>$activation->redeem($code));
 $db->prepare('UPDATE subscriptions SET valid_until=? WHERE account_id=?')->execute([time()+600,$id]);
 $i=$activation->redeem($code);denied(fn()=>$activation->redeem($code));
 $r=$lease->issue($i['token'],$seat);$payload=base64_decode($r['payload'],true);$sig=base64_decode($r['signature'],true);
 check(sodium_crypto_sign_verify_detached($sig,$payload,sodium_crypto_sign_publickey_from_secretkey($key)));
 $p=json_decode($payload,true,8,JSON_THROW_ON_ERROR);check($p['seat']===$seat&&$p['installation']===$i['installation']&&$p['exp']>time()&&$p['exp']<=time()+600);
 $lease->issue($i['token'],$seat);denied(fn()=>$lease->issue($i['token'],smokeUuid()));
 $db->prepare('UPDATE subscriptions SET valid_until=0 WHERE account_id=?')->execute([$id]);denied(fn()=>$lease->issue($i['token'],$seat));
 echo "Activation, signature, seat limit, renewal and expiry: OK\n";
}catch(Throwable){$failed=true;fwrite(STDERR,"License smoke failed\n");}
finally{
 if($db&&$db->inTransaction())$db->rollBack();
 if($created){try{$db->beginTransaction();$db->prepare('DELETE l FROM seat_leases l JOIN installations i ON i.id=l.installation_id WHERE i.account_id=?')->execute([$id]);foreach(['installations','activation_codes','account_security','subscriptions'] as $table)$db->prepare("DELETE FROM $table WHERE account_id=?")->execute([$id]);$db->prepare('DELETE FROM accounts WHERE id=?')->execute([$id]);$db->commit();echo "Synthetic account removed\n";}catch(Throwable){if($db->inTransaction())$db->rollBack();$failed=true;fwrite(STDERR,"Cleanup failed; synthetic account requires review\n");}}
}
exit($failed?1:0);
