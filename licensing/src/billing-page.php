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
   .'<p><a class="btn" href="/account/billing">К подписке и заказам</a></p></section>',true);
 }
 if($outcome['status']==='pending')throw new DomainException('Срок оплаты этого заказа истёк. Рассчитайте стоимость снова.');
 go('/account/billing');
};
$review=null;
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
  }elseif($action==='create'){
   $stored=$_SESSION['billing_review']??null;
   if(!is_array($stored)||$stored['account']!==$id||($stored['mode']??null)!==$mode||$stored['id']!==($_POST['order_id']??null)){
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
}elseif($method!=='GET'){http_response_code(405);page('Ошибка','<h1>Метод не поддерживается</h1>');}
$unit=$billing->unitPrice($id);
$fmt=fn(int $n)=>number_format($n/100,2,',',' ').' ₽';
$html='<h1>Подписка и заказы</h1><p><a class="btn" href="/account">Вернуться в кабинет</a></p>'.($liveBilling?'':($testBilling?'<p class="notice">Тестовый режим. Реальные платежи не принимаются. Один расчётный период — 30 дней.</p>':'<p class="notice">Онлайн-оплата пока недоступна.</p>'));
if($error!=='')$html.='<p class="notice">'.h($error).'</p>';
if($review!==null){
 $quote=$review['quote'];
 $term=$quote['periods']===0?'До '.gmdate('d.m.Y',$quote['base_until']).' (срок подписки не меняется)':($quote['periods']*30).' дней';
 $html.='<section><h2>Проверьте заказ</h2><dl><dt>Рабочих мест</dt><dd>'.(int)$quote['seats'].'</dd><dt>Период доступа</dt><dd>'.h($term).'</dd><dt>Итого</dt><dd><strong>'.h($fmt($quote['amount'])).'</strong></dd></dl>'
  .($liveBilling?'<p>Оплата через ЮKassa. Перед оплатой ознакомьтесь с <a href="/offer">публичной офертой</a>.</p>':'')
  .'<form method="post" action="/account/billing">'.csrf().'<input type="hidden" name="order_id" value="'.h($review['id']).'"><button name="billing_action" value="create">'.($liveBilling?'Перейти к оплате':'Создать тестовый заказ').'</button></form>'
  .'<p><a href="/account/billing">Изменить параметры</a></p></section>';
}elseif(($liveBilling||$testBilling)&&$unit>0){
 $q=$pdo->prepare('SELECT seat_limit,valid_until FROM subscriptions WHERE account_id=?');$q->execute([$id]);$subscription=$q->fetch(PDO::FETCH_ASSOC);
 $currentSeats=(int)($subscription['seat_limit']??0);
 $active=$currentSeats>0&&(int)$subscription['valid_until']>time();
 $html.='<section><h2>'.($active?'Продлить подписку':'Оформить подписку').'</h2><p>Цена за место: '.h($fmt($unit)).' за 30 дней.</p>'
  .'<form method="post" action="/account/billing">'.csrf()
  .($active?'<p>Рабочих мест: '.$currentSeats.'</p><input type="hidden" name="seats" value="'.$currentSeats.'">':'<label>Рабочих мест<input type="number" name="seats" min="1" max="1000" value="1" required></label>')
  .'<label>Периодов по 30 дней<input type="number" name="periods" min="1" max="12" value="1" required></label><button name="billing_action" value="review">Рассчитать стоимость</button></form></section>';
 if($active&&$currentSeats<1000){
  $html.='<section><h2>Добавить рабочие места</h2><p>Доплата за оставшееся время. Дата окончания подписки сохраняется.</p>'
   .'<form method="post" action="/account/billing">'.csrf().'<input type="hidden" name="order_type" value="upgrade"><label>Итоговое число мест<input type="number" name="seats" min="'.($currentSeats+1).'" max="1000" value="'.($currentSeats+1).'" required></label><button name="billing_action" value="review">Рассчитать доплату</button></form></section>';
 }
}
$html.='<section><h2>История заказов</h2>';
foreach($billing->history($id) as $o){
 $expires=(int)$o['expires_at']<=time();
 $status=match($o['status']){'paid'=>$o['mode']==='test'?'Подтверждён (тест)':'Оплачен','review'=>'Требует проверки','cancelled'=>'Отменён',default=>$expires?'Истёк':'Ожидает подтверждения'};
 $html.='<article><strong>'.h($fmt((int)$o['amount_kopecks'])).'</strong><p>'.(int)$o['seats'].' мест · '.((int)$o['periods']===0?'докупка':(int)$o['periods'].' периодов').' · '.h($status).'</p><small>'.h($o['id']).'</small>';
 if($o['mode']==='live'&&$o['status']==='pending'&&$checkout!==null){
  $html.='<form method="post" action="/account/billing">'.csrf().'<input type="hidden" name="order_id" value="'.h($o['id']).'"><button name="billing_action" value="pay">'.($liveBilling&&!$expires?'Открыть оплату':'Проверить статус').'</button></form>';
 }
 $html.='</article>';
}
page('Подписка',$html.'</section>');
