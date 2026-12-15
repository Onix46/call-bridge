<?php
declare(strict_types=1);
require_once __DIR__.'/SubscriptionAccess.php';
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
 public static function reviewIsFresh(mixed $reviewedAt,int $now):bool{
  return is_int($reviewedAt)&&$reviewedAt<=$now&&$reviewedAt>$now-self::REVIEW_TTL;
 }
 public function pendingOrder(string $account,string $mode,int $now):array|false{
  $q=$this->db->prepare("SELECT id,amount_kopecks,expires_at FROM billing_orders WHERE account_id=? AND mode=? AND status='pending' AND expires_at>? ORDER BY created_at DESC,id DESC LIMIT 1");
  $q->execute([$account,$mode,$now]);
  return $q->fetch(PDO::FETCH_ASSOC);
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
   if($this->pendingOrder($account,$mode,$now))throw new DomainException('Сначала завершите оплату уже созданного заказа или дождитесь окончания его срока.');
   $unit=$this->unitPrice($account,true);
   $quote=$this->orderQuote($subscription,$seats,$periods,$unit,$now);
   if($reviewedQuote!==null){
    $reviewedAt=$reviewedQuote['quoted_at']??0;
    if(!self::reviewIsFresh($reviewedAt,$now)
       ||$reviewedQuote!==$this->orderQuote($subscription,$seats,$periods,$unit,$reviewedAt)
       ||$reviewedQuote['active']!==$quote['active']||$reviewedQuote['starts_at']!==$quote['starts_at']){
     throw new DomainException('Условия заказа изменились или расчёт устарел. Рассчитайте стоимость снова.');
    }
    $quote=$reviewedQuote;
   }
   $amount=$quote['amount'];
   $expires=$periods===0?min($now+1800,$quote['current_until']):$now+1800;
   $q=$this->db->prepare("INSERT INTO billing_orders(id,account_id,seats,periods,unit_price_kopecks,amount_kopecks,currency,mode,created_at,expires_at,base_seats,base_until,base_next_seats,base_next_until) VALUES(?,?,?,?,?,?,'RUB',?,?,?,?,?,?,?)");
   $q->execute([$id,$account,$seats,$periods,$unit,$amount,$mode,$now,$expires,
    $quote['base_seats'],$quote['base_until'],$quote['base_next_seats'],$quote['base_next_until']]);
   $this->db->commit();return ['id'=>$id,'amount'=>$amount];
  }catch(Throwable $e){if($this->db->inTransaction())$this->db->rollBack();throw $e;}
 }
 private function subscription(string $account,bool $lock):array{
  $subscription=(new SubscriptionAccess($this->db))->get($account,$lock);
  if(!$subscription)throw new DomainException('Подписка не найдена.');
  $q=$this->db->prepare('SELECT verified_at FROM account_security WHERE account_id=?');
  $q->execute([$account]);if(!$q->fetchColumn())throw new DomainException('Подтвердите email.');
  $q=$this->db->prepare('SELECT valid_until FROM trial_grants WHERE account_id=?');
  $q->execute([$account]);$subscription['trial_until']=(int)$q->fetchColumn();
  return $subscription;
 }
 public function plan(string $account,int $now):array{
  $raw=$this->subscription($account,false);
  $current=SubscriptionAccess::effective($raw,$now);
  $current['trial']=$current['valid_until']>$now&&$current['valid_until']===$raw['trial_until'];
  return $current;
 }
 public function unitPrice(?string $account=null,bool $lock=false):int{
  $q=$this->db->prepare('SELECT COALESCE(a.monthly_price_override_kopecks,t.monthly_price_kopecks)'
   .' FROM tariff_settings t LEFT JOIN accounts a ON a.id=? WHERE t.id=1'.($lock?' LOCK IN SHARE MODE':''));
  $q->execute([$account]);
  return (int)$q->fetchColumn();
 }
 private function orderQuote(array $subscription,int $seats,int $periods,int $unit,int $now):array{
  if($seats<1||$seats>1000||$periods<0||$periods>12)throw new DomainException('Недопустимые параметры заказа.');
  $current=SubscriptionAccess::effective($subscription,$now);
  $active=$current['valid_until']>$now&&$current['seat_limit']>0;
  $starts=0;
  if($periods===0){
   if(!$active||$seats<=$current['seat_limit']||$current['valid_until']===$subscription['trial_until']){
    throw new DomainException('Докупка мест доступна в течение оплаченного периода.');
   }
   $amount=self::upgradeQuote($seats-$current['seat_limit'],$unit,$current['valid_until']-$now);
  }else{
   if($current['next_until']>0&&$seats!==$current['next_seats']){
    throw new DomainException('Следующий период уже оплачен. Его можно продлить с тем же количеством мест.');
   }
   $starts=$active?max($current['valid_until'],$current['next_until']):0;
   $amount=self::quote($seats,$periods,$unit);
  }
  return ['seats'=>$seats,'periods'=>$periods,'unit'=>$unit,'amount'=>$amount,
   'base_seats'=>(int)$subscription['seat_limit'],'base_until'=>(int)$subscription['valid_until'],
   'base_next_seats'=>(int)$subscription['next_seats'],'base_next_until'=>(int)$subscription['next_until'],
   'current_until'=>$current['valid_until'],'starts_at'=>$starts,'active'=>$active,'quoted_at'=>$now];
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
   $sub=(new SubscriptionAccess($this->db))->get($account,true);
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
   if($capturedAt<(int)$o['created_at']||$capturedAt>=(int)$o['expires_at']||(int)$sub['seat_limit']!==(int)$o['base_seats']||(int)$sub['valid_until']!==(int)$o['base_until']
      ||(int)$sub['next_seats']!==(int)$o['base_next_seats']||(int)$sub['next_until']!==(int)$o['base_next_until']){
    $q=$this->db->prepare("UPDATE billing_orders SET status='review' WHERE id=?");$q->execute([$orderId]);$this->db->commit();return 'review';
   }
   $current=SubscriptionAccess::effective($sub,$capturedAt);
   $seats=(int)$o['seats'];$periods=(int)$o['periods'];
   if($periods===0){
    $current['seat_limit']=$seats;
   }else{
    $q=$this->db->prepare('SELECT valid_until FROM trial_grants WHERE account_id=?');
    $q->execute([$account]);$trialUntil=(int)$q->fetchColumn();
    $until=$current['valid_until'];
    $queued=$current['next_until']>0;
    if($queued||($until>$capturedAt&&($seats!==$current['seat_limit']||$until===$trialUntil))){
     $current['next_seats']=$seats;
     $current['next_until']=self::expiry(max($until,$current['next_until']),$capturedAt,$periods);
    }else{
     $current['seat_limit']=$seats;
     $current['valid_until']=self::expiry($until,$now,$periods);
    }
   }
   $q=$this->db->prepare('UPDATE subscriptions SET seat_limit=?,valid_until=?,next_seats=?,next_until=? WHERE account_id=?');
   $q->execute([$current['seat_limit'],$current['valid_until'],$current['next_seats'],$current['next_until'],$account]);
   $q=$this->db->prepare("UPDATE billing_orders SET status='paid',paid_at=? WHERE id=?");$q->execute([$capturedAt,$orderId]);$this->db->commit();return 'paid';
  }catch(Throwable $e){if($this->db->inTransaction())$this->db->rollBack();throw $e;}
 }
}
