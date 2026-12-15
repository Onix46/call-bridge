<?php
declare(strict_types=1);
require_once __DIR__.'/SubscriptionAccess.php';
final class OwnerAdmin {
 public function __construct(private PDO $db){}
 public function allowed(string $id):bool {
  $q=$this->db->prepare('SELECT 1 FROM owner_admins WHERE account_id=?');$q->execute([$id]);return (bool)$q->fetchColumn();
 }
 private function requireAdmin(string $id):void {if(!$this->allowed($id))throw new DomainException('Доступ запрещён.');}
 private function audit(string $admin,string $action,?string $target,array $details):void{
  $q=$this->db->prepare('INSERT INTO owner_audit(admin_id,action_name,target_id,details) VALUES(?,?,?,?)');$q->execute([$admin,$action,$target,json_encode($details,JSON_THROW_ON_ERROR)]);
 }
 public function setSubscription(string $admin,string $target,int $limit,int $until):void{
  if($limit<0||$limit>100000||$until<0||$until>time()+3660*86400)throw new DomainException('Недопустимый лимит или срок.');
  $this->db->beginTransaction();
  try{
   $this->requireAdmin($admin);
   $raw=(new SubscriptionAccess($this->db))->get($target,true);
   $old=$raw?SubscriptionAccess::effective($raw,time()):false;
   if(!$old)throw new DomainException('Аккаунт не найден.');
   if($old['next_until']>0)throw new DomainException('У аккаунта уже оплачен следующий период. Измените доступ после его начала.');
   $q=$this->db->prepare('UPDATE subscriptions SET seat_limit=?,valid_until=?,next_seats=0,next_until=0 WHERE account_id=?');$q->execute([$limit,$until,$target]);
   if($limit===0||$until<=time()){$q=$this->db->prepare('DELETE FROM activation_codes WHERE account_id=? AND used_at IS NULL');$q->execute([$target]);}
   $this->audit($admin,'subscription_override',$target,['old'=>$old,'new'=>['seat_limit'=>$limit,'valid_until'=>$until]]);
   $this->db->commit();
  }catch(Throwable $e){if($this->db->inTransaction())$this->db->rollBack();throw $e;}
 }
 public function setTariff(string $admin,int $price,int $days,int $seats):void{
  if($price<1||$price>100000000||$days<0||$days>90||$seats<0||$seats>100||(($days===0)!==($seats===0)))throw new DomainException('Недопустимые параметры тарифа.');
  $this->db->beginTransaction();
  try{$this->requireAdmin($admin);$q=$this->db->prepare('INSERT INTO tariff_settings(id,monthly_price_kopecks,trial_days,trial_seats) VALUES(1,?,?,?) ON DUPLICATE KEY UPDATE monthly_price_kopecks=VALUES(monthly_price_kopecks),trial_days=VALUES(trial_days),trial_seats=VALUES(trial_seats)');$q->execute([$price,$days,$seats]);$this->audit($admin,'tariff_update',null,['monthly_price_kopecks'=>$price,'trial_days'=>$days,'trial_seats'=>$seats]);$this->db->commit();}catch(Throwable $e){if($this->db->inTransaction())$this->db->rollBack();throw $e;}
 }
 public function setAccountPrice(string $admin,string $target,?int $price):void{
  if($price!==null&&($price<1||$price>100000000))throw new DomainException('Недопустимая цена.');
  $this->db->beginTransaction();
  try{
   $this->requireAdmin($admin);
   $q=$this->db->prepare('SELECT monthly_price_override_kopecks FROM accounts WHERE id=? FOR UPDATE');
   $q->execute([$target]);
   $row=$q->fetch(PDO::FETCH_ASSOC);
   if(!$row)throw new DomainException('Аккаунт не найден.');
   $old=$row['monthly_price_override_kopecks'];
   $q=$this->db->prepare('UPDATE accounts SET monthly_price_override_kopecks=? WHERE id=?');
   $q->execute([$price,$target]);
   $this->audit($admin,'account_price_update',$target,['old'=>$old===null?null:(int)$old,'new'=>$price]);
   $this->db->commit();
  }catch(Throwable $e){if($this->db->inTransaction())$this->db->rollBack();throw $e;}
 }
 public function dashboard(string $admin,int $offset=0):array{
  $this->requireAdmin($admin);$offset=max(0,min($offset,1000000));
  $q=$this->db->prepare('SELECT COUNT(*) total,COALESCE(SUM(CASE WHEN s.valid_until>? AND s.seat_limit>0 THEN 1 ELSE 0 END),0) active,COALESCE(SUM(CASE WHEN s.valid_until>? THEN s.seat_limit ELSE 0 END),0) licensed FROM accounts a LEFT JOIN '.SubscriptionAccess::relation().' s ON a.id=s.account_id');$q->execute([time(),time()]);$stats=$q->fetch(PDO::FETCH_ASSOC);
  $q=$this->db->prepare('SELECT a.id,a.email,a.monthly_price_override_kopecks,s.seat_limit,s.valid_until FROM accounts a LEFT JOIN '.SubscriptionAccess::relation().' s ON a.id=s.account_id ORDER BY a.created_at DESC,a.id LIMIT 50 OFFSET ?');$q->bindValue(1,$offset,PDO::PARAM_INT);$q->execute();$accounts=$q->fetchAll(PDO::FETCH_ASSOC);
  $tariff=$this->db->query('SELECT monthly_price_kopecks,trial_days,trial_seats FROM tariff_settings WHERE id=1')->fetch(PDO::FETCH_ASSOC);
  $audit=$this->db->query('SELECT action_name,target_id,created_at FROM owner_audit ORDER BY id DESC LIMIT 20')->fetchAll(PDO::FETCH_ASSOC);
  $orders=$this->db->query("SELECT o.id,a.email,o.seats,o.periods,o.amount_kopecks,o.status,o.mode,o.created_at,(SELECT COUNT(*) FROM billing_events e WHERE e.order_id=o.id) event_count FROM billing_orders o JOIN accounts a ON a.id=o.account_id ORDER BY o.created_at DESC,o.id DESC LIMIT 50")->fetchAll(PDO::FETCH_ASSOC);
  return compact('stats','accounts','tariff','audit','orders');
 }
}
