<?php
declare(strict_types=1);
require_once __DIR__.'/BillingService.php';
require_once __DIR__.'/YooKassaCheckout.php';
$id=requireAccount();$pdo=db();$billing=new BillingService($pdo);
if(!(new AuthSecurity($pdo))->state($id)['verified_at']){http_response_code(403);page('Подписка','<h1>Подтвердите email</h1>');}
$error='';
$checkout=YooKassaCheckout::configured($pdo);
$liveBilling=$checkout!==null&&getenv('CB_BILLING_LIVE_ENABLED')==='1';
$testBilling=!$liveBilling&&getenv('CB_BILLING_TEST_ENABLED')==='1';
$mode=$liveBilling?'live':'test';
$payOrder=static function(string $orderId)use($checkout,$id):never{
 if($checkout===null)throw new DomainException('Проверка платежей пока недоступна.');
 $outcome=$checkout->open($id,$orderId);
 if(isset($outcome['url'])){
  // Keep the form response on this origin before navigating to the verified checkout URL.
  header('Cache-Control: no-store');
  page('Оплата через ЮKassa','<section><h1>Оплата через ЮKassa</h1>'
   .'<p>Если страница оплаты не открылась автоматически, нажмите кнопку ниже.</p>'
   .'<p><a id="payment-destination" class="btn" href="'.h($outcome['url']).'" rel="noreferrer">Перейти в ЮKassa</a></p>'
   .'<p><a class="aux-btn" href="/account/billing">К подписке и заказам</a></p></section>',true);
 }
 if($outcome['status']==='pending')throw new DomainException('Срок оплаты этого заказа истёк. Рассчитайте стоимость снова.');
 go('/account/billing');
};
$review=null;
$stored=$_SESSION['billing_review']??null;
$usableReview=($liveBilling||$testBilling)&&is_array($stored)&&($stored['account']??null)===$id
 &&($stored['mode']??null)===$mode&&BillingService::reviewIsFresh($stored['quote']['quoted_at']??null,time());
if($method==='POST'){
 if(!is_string($_POST['csrf']??null)||!hash_equals($_SESSION['csrf'],$_POST['csrf'])){http_response_code(403);page('Ошибка','<h1>Сессия устарела</h1>');}
 try{
  $action=$_POST['billing_action']??'';
  if($action==='pay'){
   $orderId=$_POST['order_id']??null;
   if(!YooKassaCheckout::validId($orderId))throw new DomainException('Заказ не найден.');
   $payOrder($orderId);
  }
  if(!$liveBilling&&!$testBilling)throw new DomainException('Онлайн-оплата пока недоступна.');
  if($action==='review'){
   unset($_SESSION['billing_review']);
   $seats=filter_var($_POST['seats']??null,FILTER_VALIDATE_INT,['options'=>['min_range'=>1,'max_range'=>1000]]);
   $periods=($_POST['order_type']??null)==='upgrade'?0:filter_var($_POST['periods']??null,FILTER_VALIDATE_INT,['options'=>['min_range'=>1,'max_range'=>12]]);
   if($seats===false||$periods===false)throw new DomainException('Проверьте параметры.');
   $review=['id'=>uuid(),'account'=>$id,'mode'=>$mode,'quote'=>$billing->preview($id,$seats,$periods,$mode)];
   $_SESSION['billing_review']=$review;
   go('/account/billing?review='.$review['id']);
  }elseif($action==='create'){
   if(!$usableReview||$stored['id']!==($_POST['order_id']??null)){
    throw new DomainException('Расчёт недоступен. Рассчитайте стоимость снова.');
   }
   $quote=$stored['quote'];
   $billing->create($id,$stored['id'],$quote['seats'],$quote['periods'],$quote,$mode);
   unset($_SESSION['billing_review']);
   if($liveBilling)$payOrder($stored['id']);
   go('/account/billing');
  }else{
   throw new DomainException('Выберите действие с заказом.');
  }
 }catch(DomainException $e){$error=$e->getMessage();}catch(Throwable $e){$error='Не удалось завершить действие. Проверьте историю заказов или повторите позже.';}
}elseif($method==='GET'){
 $reviewId=$_GET['review']??null;
 if(!isset($_GET['edit'])&&$usableReview&&($reviewId===null||$reviewId===$stored['id']))$review=$stored;
 elseif($reviewId!==null)$error='Расчёт недоступен. Рассчитайте стоимость снова.';
}else{http_response_code(405);page('Ошибка','<h1>Метод не поддерживается</h1>');}
header('Cache-Control: no-store');
$unit=$billing->unitPrice($id);
$now=time();
$pending=$liveBilling?$billing->pendingOrder($id,'live',$now):false;
$plan=$billing->plan($id,$now);
$currentSeats=$plan['seat_limit'];
$active=$currentSeats>0&&$plan['valid_until']>$now;
$moscow=new DateTimeZone('Europe/Moscow');
$date=static fn(int $at)=>(new DateTimeImmutable('@'.$at))->setTimezone($moscow)->format('d.m.Y в H:i').' МСК';
$fmt=fn(int $n)=>number_format($n/100,2,',',' ').' ₽';
$offerLink='<a class="aux-btn" href="/offer" target="_blank" rel="noopener noreferrer">Публичная оферта (новая вкладка)</a>';
$payForm=static fn(string $orderId,string $label)=>'<form method="post" action="/account/billing">'.csrf()
 .'<input type="hidden" name="order_id" value="'.h($orderId).'">'
 .'<button name="billing_action" value="pay">'.h($label).'</button></form>';
$html='<h1>Подписка и заказы</h1><p><a class="aux-btn" href="/account">Вернуться в кабинет</a></p>'.($liveBilling?'':($testBilling?'<p class="notice">Тестовый режим. Реальные платежи не принимаются. Один расчётный период — 30 дней.</p>':'<p class="notice">Онлайн-оплата пока недоступна.</p>'));
if($error!=='')$html.='<p class="notice">'.h($error).'</p>';
$html.='<section><h2>'.($plan['trial']?'Текущий пробный доступ':'Текущая подписка').'</h2>';
$html.=$active?'<dl><dt>Рабочих мест</dt><dd>'.$currentSeats.'</dd><dt>Действует до</dt><dd>'.h($date($plan['valid_until'])).'</dd></dl>'
 :'<p>Сейчас активного доступа нет.</p>';
if($plan['next_until']>0){
 $html.='<p><strong>Следующий период оплачен.</strong> Рабочих мест: '.$plan['next_seats']
  .'. С '.h($date($plan['valid_until'])).' до '.h($date($plan['next_until'])).'.</p>';
}
$html.='</section>';
if($pending){
 $html.='<section><h2>Заказ ожидает оплаты</h2><p>К оплате <strong>'.h($fmt((int)$pending['amount_kopecks']))
  .'</strong>. Срок заказа до '.h($date((int)$pending['expires_at'])).'.</p>'
  .'<p>Перед оплатой ознакомьтесь с условиями.</p><p>'.$offerLink.'</p>'
  .$payForm($pending['id'],'Продолжить оплату').'</section>';
}elseif($review!==null){
 $quote=$review['quote'];
 $term=$quote['periods']===0
  ?'До '.$date($quote['current_until']).' (доплата только за новые места)'
  :($quote['periods']*30).' дней '.($quote['starts_at']>0?'с '.$date($quote['starts_at']):'после оплаты');
 $html.='<section><h2>Проверьте заказ</h2><dl><dt>Рабочих мест</dt><dd>'.(int)$quote['seats'].'</dd><dt>Период доступа</dt><dd>'.h($term).'</dd><dt>Итого</dt><dd><strong>'.h($fmt($quote['amount'])).'</strong></dd></dl>'
  .($liveBilling?'<p>Оплата через ЮKassa. Перед оплатой ознакомьтесь с условиями.</p><p>'.$offerLink.'</p>':'')
  .'<form method="post" action="/account/billing">'.csrf().'<input type="hidden" name="order_id" value="'.h($review['id']).'"><button name="billing_action" value="create">'.($liveBilling?'Перейти к оплате':'Создать тестовый заказ').'</button></form>'
  .'<p><a class="aux-btn" href="/account/billing?edit=1">Изменить параметры</a></p></section>';
}elseif(($liveBilling||$testBilling)&&$unit>0){
 $nextSeats=$plan['next_seats']?:($active&&!$plan['trial']?$currentSeats:1);
 $html.='<section><h2>'.($active?'Следующий платный период':'Оформить подписку').'</h2><p>Цена за место: '.h($fmt($unit)).' за 30 дней.</p>'
  .($active?'<p>Текущий доступ сохранится до указанной выше даты. Вы оплачиваете выбранные места на новый период.</p>':'')
  .'<form method="post" action="/account/billing">'.csrf()
  .($plan['next_until']>0
   ?'<p>Рабочих мест: '.$nextSeats.'</p><input type="hidden" name="seats" value="'.$nextSeats.'">'
   :'<label>Рабочих мест на новый период<input type="number" name="seats" min="1" max="1000" value="'.$nextSeats.'" required></label>')
  .'<label>Периодов по 30 дней<input type="number" name="periods" min="1" max="12" value="1" required></label><button name="billing_action" value="review">Рассчитать стоимость</button></form></section>';
 if($active&&!$plan['trial']&&$currentSeats<1000){
  $html.='<section><h2>Добавить места на текущий период</h2><p>Доплата только за дополнительные места на оставшееся время. Срок текущего периода сохраняется.</p>'
   .'<form method="post" action="/account/billing">'.csrf().'<input type="hidden" name="order_type" value="upgrade"><label>Итоговое число мест<input type="number" name="seats" min="'.($currentSeats+1).'" max="1000" value="'.($currentSeats+1).'" required></label><button name="billing_action" value="review">Рассчитать доплату</button></form></section>';
 }
}
$html.='<section><h2>История заказов</h2>';
foreach($billing->history($id) as $o){
 $expires=(int)$o['expires_at']<=time();
 $status=match($o['status']){'paid'=>$o['mode']==='test'?'Подтверждён (тест)':'Оплачен','review'=>'Требует проверки','cancelled'=>'Отменён',default=>$expires?'Истёк':'Ожидает подтверждения'};
 $html.='<article><strong>'.h($fmt((int)$o['amount_kopecks'])).'</strong><p>'.(int)$o['seats'].' мест · '.((int)$o['periods']===0?'докупка':(int)$o['periods'].' периодов').' · '.h($status).'</p><small>'.h($o['id']).'</small>';
 if($o['mode']==='live'&&$o['status']==='pending'&&$checkout!==null&&($pending===false||$o['id']!==$pending['id'])){
  $html.=$payForm($o['id'],$liveBilling&&!$expires?'Открыть оплату':'Проверить статус');
 }
 $html.='</article>';
}
page('Подписка',$html.'</section>');
