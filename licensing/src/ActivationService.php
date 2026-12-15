<?php
declare(strict_types=1);
require_once __DIR__.'/SubscriptionAccess.php';
final class ActivationService {
 public function __construct(private PDO $db){}
 public function redeem(string $code): array {
  if(!preg_match('/^[a-f0-9]{64}$/D',$code))throw new DomainException('Invalid activation code');
  $this->db->beginTransaction();
  try{
   $q=$this->db->prepare('SELECT account_id,expires_at,used_at FROM activation_codes WHERE code_hash=? FOR UPDATE');$q->execute([hash('sha256',$code)]);$row=$q->fetch(PDO::FETCH_ASSOC);
   if(!$row||$row['used_at']!==null||(int)$row['expires_at']<=time())throw new DomainException('Invalid activation code');
   $raw=(new SubscriptionAccess($this->db))->get($row['account_id'],true);
   $s=$raw?SubscriptionAccess::effective($raw,time()):false;
   if(!$s||(int)$s['seat_limit']<1||(int)$s['valid_until']<=time())throw new DomainException('Subscription inactive');
   $q=$this->db->prepare('SELECT verified_at FROM account_security WHERE account_id=?');$q->execute([$row['account_id']]);if(!$q->fetchColumn())throw new DomainException('Email verification required');
   $hex=bin2hex(random_bytes(16));$id=substr($hex,0,8).'-'.substr($hex,8,4).'-4'.substr($hex,13,3).'-8'.substr($hex,17,3).'-'.substr($hex,20,12);
   $token=bin2hex(random_bytes(32));
   $q=$this->db->prepare('INSERT INTO installations(id,account_id,token_hash) VALUES(?,?,?)');$q->execute([$id,$row['account_id'],hash('sha256',$token)]);
   $q=$this->db->prepare('UPDATE activation_codes SET used_at=? WHERE code_hash=?');$q->execute([time(),hash('sha256',$code)]);
   $this->db->commit();return ['installation'=>$id,'token'=>$token];
  }catch(Throwable $e){if($this->db->inTransaction())$this->db->rollBack();throw $e;}
 }
}
