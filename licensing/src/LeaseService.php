<?php
declare(strict_types=1);
require_once __DIR__.'/SubscriptionAccess.php';
final class LeaseService {
 public function __construct(private PDO $db, private string $secretKey, private int $ttl = 3600) {
  if (strlen($secretKey)!==SODIUM_CRYPTO_SIGN_SECRETKEYBYTES || $ttl<60 || $ttl>86400) throw new InvalidArgumentException('Invalid signing configuration');
 }
 public function issue(string $token,string $seat): array {
  if (!preg_match('/^[a-f0-9]{64}$/D',$token) || !preg_match('/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/D',$seat)) throw new DomainException('Invalid credentials');
  $q=$this->db->prepare('SELECT id,account_id FROM installations WHERE token_hash=?');
  $q->execute([hash('sha256',$token)]); $i=$q->fetch(PDO::FETCH_ASSOC);
  if (!$i) throw new DomainException('Invalid credentials');
  $this->db->beginTransaction();
  try {
   $raw=(new SubscriptionAccess($this->db))->get($i['account_id'],true);
   $now=time();$s=$raw?SubscriptionAccess::effective($raw,$now):false;
   if (!$s || (int)$s['valid_until'] <= $now || (int)$s['seat_limit']<1) throw new DomainException('Subscription inactive');
   $q=$this->db->prepare('SELECT l.installation_id,l.seat_id FROM seat_leases l JOIN installations i ON i.id=l.installation_id WHERE i.account_id=? AND l.expires_at>? FOR UPDATE');
   $q->execute([$i['account_id'],$now]);$rows=$q->fetchAll(PDO::FETCH_ASSOC);
   $existing=false; foreach($rows as $row) if($row['installation_id']===$i['id'] && $row['seat_id']===$seat) $existing=true;
   if(count($rows)>(int)$s['seat_limit'] || (!$existing && count($rows)>=(int)$s['seat_limit'])) throw new DomainException('Seat limit reached');
   $exp=min($now+$this->ttl,(int)$s['valid_until']);
   $q=$this->db->prepare('INSERT INTO seat_leases (installation_id,seat_id,expires_at) VALUES (?,?,?) ON DUPLICATE KEY UPDATE expires_at=VALUES(expires_at)');
   $q->execute([$i['id'],$seat,$exp]);
   $payload=json_encode(['v'=>1,'aud'=>'call-bridge-seat','installation'=>$i['id'],'seat'=>$seat,'iat'=>$now,'exp'=>$exp],JSON_THROW_ON_ERROR|JSON_UNESCAPED_SLASHES);
   $result=['payload'=>base64_encode($payload),'signature'=>base64_encode(sodium_crypto_sign_detached($payload,$this->secretKey))];
   $this->db->commit();return $result;
  } catch(Throwable $e){if($this->db->inTransaction())$this->db->rollBack();throw $e;}
 }
}
