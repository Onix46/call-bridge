<?php
declare(strict_types=1);
final class BillingService {
 private const REVIEW_TTL=300;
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
 private function modeEnabled(string $mode):void{
  if($mode==='test'){$this->testEnabled();return;}
  if($mode!=='live'||getenv('CB_BILLING_LIVE_ENABLED')!=='1')throw new DomainException('Онлайн-оплата пока недоступна.');
 }
 public function preview(string $account,int $seats,int $periods,string $mode='test'):array{
  $this->modeEnabled($mode);
  $subscription=$this->subscription($account,false);
  return $this->orderQuote($subscription,$seats,$periods,$this->unitPrice($account),time());
 }
 public function create(string $account,string $id,int $seats,int $periods,?array $reviewedQuote=null,string $mode='test'):array{
  $this->modeEnabled($mode);
  if($mode==='live'&&$reviewedQuote===null)throw new DomainException('Сначала проверьте сумму заказа.');
  $this->db->beginTransaction();
  try{
   $subscription=$this->subscription($account,true);
   $now=time();
   $q=$this->db->prepare("SELECT id FROM billing_orders WHERE account_id=? AND mode=? AND status='pending' AND expires_at>? LIMIT 1");$q->execute([$account,$mode,$now]);if($q->fetchColumn())throw new DomainException('Уже имеется действующий неоплаченный заказ.');
   $unit=$this->unitPrice($account,true);
   $quote=$this->orderQuote($subscription,$seats,$periods,$unit,$now);
   if($reviewedQuote!==null){
    $reviewedAt=$reviewedQuote['quoted_at']??0;
    if(!is_int($reviewedAt)||$reviewedAt>$now||$reviewedAt<=$now-self::REVIEW_TTL
       ||$reviewedQuote!==$this->orderQuote($subscription,$seats,$periods,$unit,$reviewedAt)
       ||$reviewedQuote['active']!==$quote['active']){
     throw new DomainException('Условия заказа изменились или расчёт устарел. Рассчитайте стоимость снова.');
    }
    $quote=$reviewedQuote;
   }
   $amount=$quote['amount'];$baseSeats=$quote['base_seats'];$baseUntil=$quote['base_until'];
   $q=$this->db->prepare("INSERT INTO billing_orders(id,account_id,seats,periods,unit_price_kopecks,amount_kopecks,currency,mode,created_at,expires_at,base_seats,base_until) VALUES(?,?,?,?,?,?,'RUB',?,?,?,?,?)");
   $q->execute([$id,$account,$seats,$periods,$unit,$amount,$mode,$now,$periods===0?min($now+1800,$baseUntil):$now+1800,$baseSeats,$baseUntil]);$this->db->commit();return ['id'=>$id,'amount'=>$amount];
  }catch(Throwable $e){if($this->db->inTransaction())$this->db->rollBack();throw $e;}
 }
 private function subscription(string $account,bool $lock):array{
  $q=$this->db->prepare('SELECT seat_limit,valid_until FROM subscriptions WHERE account_id=?'.($lock?' FOR UPDATE':''));
  $q->execute([$account]);$subscription=$q->fetch(PDO::FETCH_ASSOC);
  if(!$subscription)throw new DomainException('Подписка не найдена.');
  $q=$this->db->prepare('SELECT verified_at FROM account_security WHERE account_id=?');
  $q->execute([$account]);if(!$q->fetchColumn())throw new DomainException('Подтвердите email.');
  return $subscription;
 }
 public function unitPrice(?string $account=null,bool $lock=false):int{
  $q=$this->db->prepare('SELECT COALESCE(a.monthly_price_override_kopecks,t.monthly_price_kopecks)'
   .' FROM tariff_settings t LEFT JOIN accounts a ON a.id=? WHERE t.id=1'.($lock?' LOCK IN SHARE MODE':''));
  $q->execute([$account]);
  return (int)$q->fetchColumn();
 }
 private function orderQuote(array $subscription,int $seats,int $periods,int $unit,int $now):array{
  if($seats<1||$seats>1000||$periods<0||$periods>12)throw new DomainException('Недопустимые параметры заказа.');
  $baseSeats=(int)$subscription['seat_limit'];$baseUntil=(int)$subscription['valid_until'];
  $active=$baseUntil>$now&&$baseSeats>0;
  if($periods===0){
   if(!$active||$seats<=$baseSeats)throw new DomainException('Для докупки нужна активная подписка и больший итоговый лимит.');
   $amount=self::upgradeQuote($seats-$baseSeats,$unit,$baseUntil-$now);
  }else{
   if($baseUntil>$now&&$baseSeats!==$seats)throw new DomainException('Продление возможно с текущим лимитом; для увеличения выберите докупку.');
   $amount=self::quote($seats,$periods,$unit);
  }
  return ['seats'=>$seats,'periods'=>$periods,'unit'=>$unit,'amount'=>$amount,'base_seats'=>$baseSeats,'base_until'=>$baseUntil,'active'=>$active,'quoted_at'=>$now];
 }
 public function history(string $account):array{
  $q=$this->db->prepare('SELECT id,seats,periods,amount_kopecks,currency,status,mode,created_at,expires_at,paid_at FROM billing_orders WHERE account_id=? ORDER BY created_at DESC,id DESC LIMIT 100');$q->execute([$account]);return $q->fetchAll(PDO::FETCH_ASSOC);
 }
 // Only a trusted CLI test harness calls this method. No public confirmation route.
 public function confirmTest(string $orderId,string $eventId,string $paymentId,int $amount,string $currency):string{
  $this->testEnabled();
  return $this->confirm('test','test',$orderId,$eventId,$paymentId,$amount,$currency,time());
 }
 // The YooKassa adapter calls this only after fetching the bound payment from the provider.
 public function confirmYooKassa(string $orderId,string $paymentId,int $amount,int $capturedAt):string{
  return $this->confirm('yookassa','live',$orderId,$paymentId,$paymentId,$amount,'RUB',$capturedAt);
 }
 private function confirm(string $provider,string $mode,string $orderId,string $eventId,string $paymentId,int $amount,string $currency,int $capturedAt):string{
  if(!preg_match('/^[a-zA-Z0-9_-]{1,128}$/D',$eventId)||!preg_match('/^[a-zA-Z0-9_-]{1,128}$/D',$paymentId)||$amount<1||$currency!=='RUB')throw new DomainException('Invalid event');
  $this->db->beginTransaction();
  try{
   $q=$this->db->prepare('SELECT account_id FROM billing_orders WHERE id=?');$q->execute([$orderId]);$account=$q->fetchColumn();if(!$account)throw new DomainException('Unknown order');
   $q=$this->db->prepare('SELECT seat_limit,valid_until FROM subscriptions WHERE account_id=? FOR UPDATE');$q->execute([$account]);$sub=$q->fetch(PDO::FETCH_ASSOC);
   $q=$this->db->prepare('SELECT * FROM billing_orders WHERE id=? FOR UPDATE');$q->execute([$orderId]);$o=$q->fetch(PDO::FETCH_ASSOC);
   if(!$sub||!$o||$o['mode']!==$mode||(int)$o['amount_kopecks']!==$amount||$o['currency']!==$currency)throw new DomainException('Payment mismatch');
   if($mode==='live'){
    $q=$this->db->prepare('SELECT payment_id FROM billing_yookassa WHERE order_id=? FOR UPDATE');
    $q->execute([$orderId]);
    if($q->fetchColumn()!==$paymentId)throw new DomainException('Unknown YooKassa payment');
   }
   $q=$this->db->prepare('SELECT order_id,event_id,payment_id,amount_kopecks,currency FROM billing_events WHERE provider=? AND (event_id=? OR payment_id=?) FOR UPDATE');$q->execute([$provider,$eventId,$paymentId]);$prior=$q->fetchAll(PDO::FETCH_ASSOC);
   if($prior){foreach($prior as $p)if($p['order_id']!==$orderId||$p['payment_id']!==$paymentId||(int)$p['amount_kopecks']!==$amount||$p['currency']!==$currency)throw new DomainException('Duplicate identifier conflict');$this->db->commit();return 'duplicate';}
   $now=time();
   $q=$this->db->prepare('INSERT INTO billing_events(provider,event_id,payment_id,order_id,amount_kopecks,currency,received_at) VALUES(?,?,?,?,?,?,?)');$q->execute([$provider,$eventId,$paymentId,$orderId,$amount,$currency,$now]);
   if($o['status']!=='pending'){$this->db->commit();return 'review_extra_payment';}
   if($capturedAt<(int)$o['created_at']||$capturedAt>=(int)$o['expires_at']||(int)$sub['seat_limit']!==(int)$o['base_seats']||(int)$sub['valid_until']!==(int)$o['base_until']){
    $q=$this->db->prepare("UPDATE billing_orders SET status='review' WHERE id=?");$q->execute([$orderId]);$this->db->commit();return 'review';
   }
   $until=(int)$o['periods']===0?(int)$sub['valid_until']:self::expiry((int)$sub['valid_until'],$now,(int)$o['periods']);
   $q=$this->db->prepare('UPDATE subscriptions SET seat_limit=?,valid_until=? WHERE account_id=?');$q->execute([(int)$o['seats'],$until,$account]);
   $q=$this->db->prepare("UPDATE billing_orders SET status='paid',paid_at=? WHERE id=?");$q->execute([$capturedAt,$orderId]);$this->db->commit();return 'paid';
  }catch(Throwable $e){if($this->db->inTransaction())$this->db->rollBack();throw $e;}
 }
}
