<?php
declare(strict_types=1);
final class OwnerMfa {
 public static function key():string {
  $k=base64_decode(getenv('CB_MFA_KEY')?:'',true);
  if($k===false||strlen($k)!==SODIUM_CRYPTO_SECRETBOX_KEYBYTES)throw new RuntimeException('MFA unavailable');
  return $k;
 }
 public static function base32(string $raw):string {
  $alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';$buffer=0;$bits=0;$out='';
  foreach(str_split($raw) as $ch){$buffer=($buffer<<8)|ord($ch);$bits+=8;while($bits>=5){$bits-=5;$out.=$alphabet[($buffer>>$bits)&31];}$buffer&=(1<<$bits)-1;}
  if($bits)$out.=$alphabet[($buffer<<(5-$bits))&31];return $out;
 }
 public static function totp(string $secret,int $counter):string{
  $hash=hash_hmac('sha1',pack('N2',intdiv($counter,4294967296),$counter%4294967296),$secret,true);
  $offset=ord($hash[19])&15;$value=unpack('N',substr($hash,$offset,4))[1]&0x7fffffff;
  return str_pad((string)($value%1000000),6,'0',STR_PAD_LEFT);
 }
 public static function verify(PDO $db,string $id,string $code):bool {
  if(!preg_match('/^[0-9]{6}$/D',$code))return false;
  $db->beginTransaction();
  try{
   $q=$db->prepare('SELECT secret_cipher,last_counter FROM owner_mfa WHERE account_id=? FOR UPDATE');$q->execute([$id]);$row=$q->fetch(PDO::FETCH_ASSOC);
   if(!$row){$db->rollBack();return false;}
   $blob=$row['secret_cipher'];$nonce=substr($blob,0,SODIUM_CRYPTO_SECRETBOX_NONCEBYTES);
   $secret=sodium_crypto_secretbox_open(substr($blob,SODIUM_CRYPTO_SECRETBOX_NONCEBYTES),$nonce,self::key());
   if($secret===false)throw new RuntimeException('MFA unavailable');
   $step=intdiv(time(),30);$match=null;
   for($i=$step-1;$i<=$step+1;$i++)if($i>(int)$row['last_counter']&&hash_equals(self::totp($secret,$i),$code))$match=$i;
   sodium_memzero($secret);
   if($match===null){$db->rollBack();return false;}
   $q=$db->prepare('UPDATE owner_mfa SET last_counter=? WHERE account_id=?');$q->execute([$match,$id]);$db->commit();return true;
  }catch(Throwable $e){if($db->inTransaction())$db->rollBack();throw $e;}
 }
}
