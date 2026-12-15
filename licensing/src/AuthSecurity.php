<?php
declare(strict_types=1);
final class AuthSecurity {
 public function __construct(private PDO $db){}
 public static function passwordAllowed(string $password):bool{
  return strlen($password)<=72&&!str_contains($password,"\0")&&preg_match('/\A.{6,}\z/us',$password)===1;
 }
 public function allow(string $scope,string $identity,int $limit=10,int $seconds=900):bool{
  $key=hash('sha256',$scope."\0".$identity);$now=time();$this->db->beginTransaction();
  try{
   $q=$this->db->prepare('INSERT IGNORE INTO auth_rate_limits(bucket,window_start,attempts) VALUES(?,?,0)');$q->execute([$key,$now]);
   $q=$this->db->prepare('SELECT window_start,attempts FROM auth_rate_limits WHERE bucket=? FOR UPDATE');$q->execute([$key]);$r=$q->fetch(PDO::FETCH_ASSOC);
   $start=(int)$r['window_start'];$count=(int)$r['attempts'];if($start+$seconds<=$now){$start=$now;$count=0;}
   $allowed=$count<$limit;if($allowed){$q=$this->db->prepare('UPDATE auth_rate_limits SET window_start=?,attempts=? WHERE bucket=?');$q->execute([$start,$count+1,$key]);}
   $this->db->commit();return $allowed;
  }catch(Throwable $e){if($this->db->inTransaction())$this->db->rollBack();throw $e;}
 }
 public function state(string $id):array{
  $q=$this->db->prepare('INSERT IGNORE INTO account_security(account_id) VALUES(?)');$q->execute([$id]);
  $q=$this->db->prepare('SELECT verified_at,session_version FROM account_security WHERE account_id=?');$q->execute([$id]);return $q->fetch(PDO::FETCH_ASSOC);
 }
 public function issue(string $id,string $purpose):string{
  if(!in_array($purpose,['verify','reset'],true))throw new InvalidArgumentException('Invalid purpose');
  $code=bin2hex(random_bytes(32));$this->db->beginTransaction();
  try{
   $this->state($id);
   $q=$this->db->prepare('SELECT account_id FROM account_security WHERE account_id=? FOR UPDATE');$q->execute([$id]);
   $q=$this->db->prepare('DELETE FROM account_tokens WHERE account_id=? AND purpose=?');$q->execute([$id,$purpose]);
   $q=$this->db->prepare('INSERT INTO account_tokens(token_hash,account_id,purpose,expires_at) VALUES(?,?,?,?)');$q->execute([hash('sha256',$code),$id,$purpose,time()+($purpose==='verify'?86400:1800)]);$this->db->commit();return $code;
  }catch(Throwable $e){if($this->db->inTransaction())$this->db->rollBack();throw $e;}
 }
 public function consume(string $code,string $purpose,?string $password=null):bool{
  if(!preg_match('/^[a-f0-9]{64}$/D',$code)||!in_array($purpose,['verify','reset'],true))return false;
  if($purpose==='reset'&&($password===null||!self::passwordAllowed($password)))return false;
  $hash=hash('sha256',$code);$this->db->beginTransaction();
  try{
   $q=$this->db->prepare('SELECT account_id FROM account_tokens WHERE token_hash=? AND purpose=?');$q->execute([$hash,$purpose]);$id=$q->fetchColumn();
   if(!$id){$this->db->rollBack();return false;}
   $q=$this->db->prepare('SELECT account_id FROM account_security WHERE account_id=? FOR UPDATE');$q->execute([$id]);
   $q=$this->db->prepare('SELECT expires_at FROM account_tokens WHERE token_hash=? AND purpose=? FOR UPDATE');$q->execute([$hash,$purpose]);$exp=$q->fetchColumn();
   if(!$exp||(int)$exp<=time()){$this->db->rollBack();return false;}
   if($purpose==='verify'){$q=$this->db->prepare('UPDATE account_security SET verified_at=? WHERE account_id=?');$q->execute([time(),$id]);}
   else{$q=$this->db->prepare('UPDATE accounts SET password_hash=? WHERE id=?');$q->execute([password_hash($password,PASSWORD_DEFAULT),$id]);$q=$this->db->prepare('UPDATE account_security SET session_version=session_version+1 WHERE account_id=?');$q->execute([$id]);}
   $q=$this->db->prepare('DELETE FROM account_tokens WHERE account_id=? AND purpose=?');$q->execute([$id,$purpose]);$this->db->commit();return true;
  }catch(Throwable $e){if($this->db->inTransaction())$this->db->rollBack();throw $e;}
 }
}
