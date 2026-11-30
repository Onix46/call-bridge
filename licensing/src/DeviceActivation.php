<?php
declare(strict_types=1);
final class DeviceActivation {
 public function __construct(private PDO $db){}
 private function check(string $value):void {if(!preg_match('/^[a-f0-9]{64}$/D',$value))throw new DomainException('Invalid activation request');}
 public function begin(string $challenge):string {
  $this->check($challenge);$id=bin2hex(random_bytes(32));
  $q=$this->db->prepare('INSERT INTO device_activation(id,challenge,expires_at) VALUES(?,?,?)');$q->execute([$id,$challenge,time()+600]);return $id;
 }
 public function approve(string $id,string $account):void {
  $this->check($id);$this->db->beginTransaction();
  try{
   $q=$this->db->prepare('SELECT seat_limit,valid_until FROM subscriptions WHERE account_id=? FOR UPDATE');$q->execute([$account]);$s=$q->fetch(PDO::FETCH_ASSOC);
   if(!$s||(int)$s['seat_limit']<1||(int)$s['valid_until']<=time())throw new DomainException('Требуется действующая подписка.');
   $q=$this->db->prepare('SELECT verified_at FROM account_security WHERE account_id=?');$q->execute([$account]);if(!$q->fetchColumn())throw new DomainException('Подтвердите email.');
   $q=$this->db->prepare('UPDATE device_activation SET account_id=? WHERE id=? AND account_id IS NULL AND used_at IS NULL AND expires_at>?');$q->execute([$account,$id,time()]);
   if($q->rowCount()!==1)throw new DomainException('Запрос истек или уже подтвержден.');
   $this->db->commit();
  }catch(Throwable $e){$this->db->rollBack();throw $e;}
 }
 public function poll(string $id,string $verifier):?array {
  $this->check($id);$this->check($verifier);$this->db->beginTransaction();
  try{
   $q=$this->db->prepare('SELECT * FROM device_activation WHERE id=? FOR UPDATE');$q->execute([$id]);$r=$q->fetch(PDO::FETCH_ASSOC);
   if(!$r||$r['used_at']!==null||(int)$r['expires_at']<=time()||!hash_equals($r['challenge'],hash('sha256',$verifier)))throw new DomainException('Invalid or expired activation request');
   if(!$r['account_id']){$this->db->commit();return null;}
   $q=$this->db->prepare('SELECT seat_limit,valid_until FROM subscriptions WHERE account_id=?');$q->execute([$r['account_id']]);$s=$q->fetch(PDO::FETCH_ASSOC);
   if(!$s||(int)$s['seat_limit']<1||(int)$s['valid_until']<=time())throw new DomainException('Subscription inactive');
   $hex=bin2hex(random_bytes(16));$installation=substr($hex,0,8).'-'.substr($hex,8,4).'-4'.substr($hex,13,3).'-8'.substr($hex,17,3).'-'.substr($hex,20,12);$token=bin2hex(random_bytes(32));
   $q=$this->db->prepare('INSERT INTO installations(id,account_id,token_hash) VALUES(?,?,?)');$q->execute([$installation,$r['account_id'],hash('sha256',$token)]);
   $q=$this->db->prepare('UPDATE device_activation SET used_at=? WHERE id=?');$q->execute([time(),$id]);$this->db->commit();return ['installation'=>$installation,'token'=>$token];
  }catch(Throwable $e){if($this->db->inTransaction())$this->db->rollBack();throw $e;}
 }
}
