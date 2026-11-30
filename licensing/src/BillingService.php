<?php
declare(strict_types=1);
final class BillingService {
 public function __construct(private PDO $db){}
 public static function quote(int $seats,int $periods,int $unit):int{
  if($seats<1||$seats>1000||$periods<1||$periods>12||$unit<1||$unit>100000000)throw new DomainException('Недопустимые параметры заказа.');
  return $seats*$periods*$unit;
 }
 public static function upgradeQuote(int $extra,int $unit,int $remaining):int{
  if($extra<1||$extra>1000||$unit<1||$unit>100000000||$remaining<1||$remaining>3660*86400)throw new DomainException('Недопустимые параметры доплаты.');
  // Split into whole periods and remainder to avoid integer overflow.
  $period=2592000;$base=$extra*$unit;
  return intdiv($remaining,$period)*$base+intdiv(($remaining%$period)*$base+$period-1,$period);
 }
 public static function expiry(int $current,int $now,int $periods):int {
  if($periods<1||$periods>12)throw new DomainException('Недопустимый период.');
  return max($current,$now)+$periods*30*86400;
 }
 private function testEnabled():void{if(getenv('CB_BILLING_TEST_ENABLED')!=='1')throw new DomainException('Тестовые платежи выключены.');}
 public function create(string $account,string $id,int $seats,int $periods):array{
  $this->testEnabled();
  if($seats<1||$seats>1000||$periods<0||$periods>12)throw new DomainException('Недопустимые параметры заказа.');
  $this->db->beginTransaction();
  try{
   $q=$this->db->prepare('SELECT seat_limit,valid_until FROM subscriptions WHERE account_id=? FOR UPDATE');$q->execute([$account]);$s=$q->fetch(PDO::FETCH_ASSOC);
   if(!$s)throw new DomainException('Подписка не найдена.');
   $q=$this->db->prepare('SELECT verified_at FROM account_security WHERE account_id=?');$q->execute([$account]);if(!$q->fetchColumn())throw new DomainException('Подтвердите email.');
   $now=time();$baseSeats=(int)$s['seat_limit'];$baseUntil=(int)$s['valid_until'];
   if($periods===0){if($baseUntil<=$now||$baseSeats<1||$seats<=$baseSeats)throw new DomainException('Для докупки нужна активная подписка и больший итоговый лимит.');}
   elseif($baseUntil>$now&&$baseSeats!==$seats)throw new DomainException('Продление возможно с текущим лимитом; для увеличения выберите докупку.');
   $q=$this->db->prepare("SELECT id FROM billing_orders WHERE account_id=? AND status='pending' AND expires_at>? LIMIT 1");$q->execute([$account,$now]);if($q->fetchColumn())throw new DomainException('Уже имеется действующий неоплаченный заказ.');
   $unit=(int)$this->db->query('SELECT monthly_price_kopecks FROM tariff_settings WHERE id=1')->fetchColumn();
   $amount=$periods===0?self::upgradeQuote($seats-$baseSeats,$unit,$baseUntil-$now):self::quote($seats,$periods,$unit);
   $q=$this->db->prepare("INSERT INTO billing_orders(id,account_id,seats,periods,unit_price_kopecks,amount_kopecks,currency,mode,created_at,expires_at,base_seats,base_until) VALUES(?,?,?,?,?,?,'RUB','test',?,?,?,?)");
   $q->execute([$id,$account,$seats,$periods,$unit,$amount,$now,$periods===0?min($now+1800,$baseUntil):$now+1800,$baseSeats,$baseUntil]);$this->db->commit();return ['id'=>$id,'amount'=>$amount];
  }catch(Throwable $e){if($this->db->inTransaction())$this->db->rollBack();throw $e;}
 }
 public function history(string $account):array{
  $q=$this->db->prepare('SELECT id,seats,periods,amount_kopecks,currency,status,mode,created_at,expires_at,paid_at FROM billing_orders WHERE account_id=? ORDER BY created_at DESC,id DESC LIMIT 100');$q->execute([$account]);return $q->fetchAll(PDO::FETCH_ASSOC);
 }
 // Only a trusted CLI test harness calls this method. No public confirmation route.
 public function confirmTest(string $orderId,string $eventId,string $paymentId,int $amount,string $currency):string{
  $this->testEnabled();
  if(!preg_match('/^[a-zA-Z0-9_-]{1,128}$/D',$eventId)||!preg_match('/^[a-zA-Z0-9_-]{1,128}$/D',$paymentId)||$amount<1||$currency!=='RUB')throw new DomainException('Invalid event');
  $this->db->beginTransaction();
  try{
   $q=$this->db->prepare('SELECT account_id FROM billing_orders WHERE id=?');$q->execute([$orderId]);$account=$q->fetchColumn();if(!$account)throw new DomainException('Unknown order');
   $q=$this->db->prepare('SELECT seat_limit,valid_until FROM subscriptions WHERE account_id=? FOR UPDATE');$q->execute([$account]);$sub=$q->fetch(PDO::FETCH_ASSOC);
   $q=$this->db->prepare('SELECT * FROM billing_orders WHERE id=? FOR UPDATE');$q->execute([$orderId]);$o=$q->fetch(PDO::FETCH_ASSOC);
   if(!$sub||!$o||$o['mode']!=='test'||(int)$o['amount_kopecks']!==$amount||$o['currency']!==$currency)throw new DomainException('Payment mismatch');
   $q=$this->db->prepare("SELECT order_id,event_id,payment_id,amount_kopecks,currency FROM billing_events WHERE provider='test' AND (event_id=? OR payment_id=?) FOR UPDATE");$q->execute([$eventId,$paymentId]);$prior=$q->fetchAll(PDO::FETCH_ASSOC);
   if($prior){foreach($prior as $p)if($p['order_id']!==$orderId||$p['payment_id']!==$paymentId||(int)$p['amount_kopecks']!==$amount||$p['currency']!==$currency)throw new DomainException('Duplicate identifier conflict');$this->db->commit();return 'duplicate';}
   $now=time();
   $q=$this->db->prepare("INSERT INTO billing_events(provider,event_id,payment_id,order_id,amount_kopecks,currency,received_at) VALUES('test',?,?,?,?,?,?)");$q->execute([$eventId,$paymentId,$orderId,$amount,$currency,$now]);
   if($o['status']!=='pending'){$this->db->commit();return 'review_extra_payment';}
   if((int)$o['expires_at']<=$now||(int)$sub['seat_limit']!==(int)$o['base_seats']||(int)$sub['valid_until']!==(int)$o['base_until']){
    $q=$this->db->prepare("UPDATE billing_orders SET status='review' WHERE id=?");$q->execute([$orderId]);$this->db->commit();return 'review';
   }
   $until=(int)$o['periods']===0?(int)$sub['valid_until']:self::expiry((int)$sub['valid_until'],$now,(int)$o['periods']);
   $q=$this->db->prepare('UPDATE subscriptions SET seat_limit=?,valid_until=? WHERE account_id=?');$q->execute([(int)$o['seats'],$until,$account]);
   $q=$this->db->prepare("UPDATE billing_orders SET status='paid',paid_at=? WHERE id=?");$q->execute([$now,$orderId]);$this->db->commit();return 'paid';
  }catch(Throwable $e){if($this->db->inTransaction())$this->db->rollBack();throw $e;}
 }
}
