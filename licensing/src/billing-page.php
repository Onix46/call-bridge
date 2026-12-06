<?php
declare(strict_types=1);
require_once __DIR__.'/BillingService.php';
$id=requireAccount();$pdo=db();$billing=new BillingService($pdo);
if(!(new AuthSecurity($pdo))->state($id)['verified_at']){http_response_code(403);page('Подписка','<h1>Подтвердите email</h1>');}
$error='';
$testBilling=getenv('CB_BILLING_TEST_ENABLED')==='1';
if($method==='POST'){
 if(!is_string($_POST['csrf']??null)||!hash_equals($_SESSION['csrf'],$_POST['csrf'])){http_response_code(403);page('Ошибка','<h1>Сессия устарела</h1>');}
 try{
  $seats=filter_var($_POST['seats']??null,FILTER_VALIDATE_INT,['options'=>['min_range'=>1,'max_range'=>1000]]);
  $periods=filter_var($_POST['periods']??null,FILTER_VALIDATE_INT,['options'=>['min_range'=>0,'max_range'=>12]]);
  if($seats===false||$periods===false)throw new DomainException('Проверьте параметры.');
  $billing->create($id,uuid(),$seats,$periods);go('/account/billing');
 }catch(DomainException $e){$error=$e->getMessage();}catch(Throwable $e){$error='Заказ не создан. Повторите позднее.';}
}elseif($method!=='GET'){http_response_code(405);page('Ошибка','<h1>Метод не поддерживается</h1>');}
$unit=(int)$pdo->query('SELECT monthly_price_kopecks FROM tariff_settings WHERE id=1')->fetchColumn();
$fmt=fn(int $n)=>number_format($n/100,2,',',' ').' ₽';
$html='<h1>Подписка и заказы</h1><p><a href="/account">Вернуться в кабинет</a></p>'.($testBilling?'<p class="notice">Тестовый режим. Реальные платежи не принимаются. Один расчётный период — 30 дней.</p>':'<p class="notice">Онлайн-оплата пока недоступна.</p>');
if($error!=='')$html.='<p class="notice">'.h($error).'</p>';
if($testBilling&&$unit>0)$html.='<section><h2>Создать тестовый заказ</h2><p>Цена за место: '.h($fmt($unit)).' за 30 дней.</p><p>Для докупки укажите итоговое количество мест и 0 периодов. Доплата рассчитывается за оставшееся время; срок подписки не меняется.</p><form method="post" action="/account/billing">'.csrf().'<label>Рабочих мест<input type="number" name="seats" min="1" max="1000" value="1" required></label><label>Периодов по 30 дней (0 — докупка)<input type="number" name="periods" min="0" max="12" value="1" required></label><button>Создать тестовый заказ</button></form></section>';
$html.='<section><h2>История заказов</h2>';
foreach($billing->history($id) as $o){$status=match($o['status']){'paid'=>$o['mode']==='test'?'Подтверждён (тест)':'Оплачен','review'=>'Требует проверки','cancelled'=>'Отменён',default=>(int)$o['expires_at']<=time()?'Истёк':'Ожидает подтверждения'};$html.='<article><strong>'.h($fmt((int)$o['amount_kopecks'])).'</strong><p>'.(int)$o['seats'].' мест · '.((int)$o['periods']===0?'докупка':(int)$o['periods'].' периодов').' · '.h($status).'</p><small>'.h($o['id']).'</small></article>';}
page('Подписка',$html.'</section>');
