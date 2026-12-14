<?php
declare(strict_types=1);
require_once __DIR__.'/OwnerAdmin.php';
require_once __DIR__.'/OwnerPrice.php';
$id=requireAccount();
$owner=new OwnerAdmin(db());
if(!(new AuthSecurity(db()))->state($id)['verified_at']||getenv('CB_OWNER_ENABLED')!=='1'||!$owner->allowed($id)){http_response_code(403);page('Доступ запрещён','<h1>Доступ запрещён</h1>');}
if((int)($_SESSION['owner_mfa_until']??0)<=time()){require __DIR__.'/owner-mfa-page.php';exit;}
function ownerInt(string $name,int $min,int $max):int{
 $v=filter_var($_POST[$name]??null,FILTER_VALIDATE_INT,['options'=>['min_range'=>$min,'max_range'=>$max]]);
 if($v===false)throw new DomainException('Проверьте числовые значения.');return $v;
}
$error='';
if($_SERVER['REQUEST_METHOD']==='POST'){
 if(!is_string($_POST['csrf']??null)||!hash_equals($_SESSION['csrf'],$_POST['csrf'])){http_response_code(403);page('Ошибка','<h1>Сессия устарела</h1>');}
 try{
  $op=$_POST['op']??'';
  if($op==='subscription'){
   $target=$_POST['account']??'';if(!is_string($target)||!preg_match('/^[a-f0-9-]{36}$/D',$target))throw new DomainException('Неверный аккаунт.');
   $date=$_POST['until']??'';if(!is_string($date))throw new DomainException('Неверная дата.');
   $until=0;if($date!==''){$d=DateTimeImmutable::createFromFormat('!Y-m-d',$date,new DateTimeZone('UTC'));if(!$d||$d->format('Y-m-d')!==$date)throw new DomainException('Неверная дата.');$until=$d->getTimestamp();}
   $owner->setSubscription($id,$target,ownerInt('limit',0,100000),$until);
  }elseif($op==='tariff')$owner->setTariff($id,ownerPriceKopecks($_POST['price']??null),ownerInt('days',0,90),ownerInt('seats',0,100));
  elseif($op==='account_price'){
   $target=$_POST['account']??'';
   if(!is_string($target)||!preg_match('/^[a-f0-9-]{36}$/D',$target))throw new DomainException('Неверный аккаунт.');
   $price=$_POST['price']??null;
   $owner->setAccountPrice($id,$target,$price===''?null:ownerPriceKopecks($price));
  }else throw new DomainException('Неизвестная операция.');
  go('/owner?saved=1');
 }catch(DomainException $e){$error=$e->getMessage();}catch(Throwable $e){$error='Операция не выполнена.';}
}elseif($_SERVER['REQUEST_METHOD']!=='GET'){http_response_code(405);page('Ошибка','<h1>Метод не поддерживается</h1>');}
$offset=max(0,min(1000000,(int)($_GET['offset']??0)));
$d=$owner->dashboard($id,$offset);$s=$d['stats'];$t=$d['tariff']?:[];
$html='<h1>Управление Call Bridge</h1><p>Только коммерческие аккаунты. Клиентские базы недоступны.</p><p><a href="/owner/feedback">Обращения</a></p>';
if($error!=='')$html.='<p class="notice">'.h($error).'</p>';elseif(isset($_GET['saved']))$html.='<p class="notice">Сохранено.</p>';
$html.='<div class="grid"><article>Аккаунтов<h2>'.(int)$s['total'].'</h2></article><article>Активных подписок<h2>'.(int)$s['active'].'</h2></article><article>Лицензировано мест<h2>'.(int)$s['licensed'].'</h2></article></div>';
$html.='<section><h2>Тариф</h2><p>Пробный доступ сейчас '.(getenv('CB_TRIAL_ENABLED')==='1'?'включён':'отключён').'.</p><form method="post" action="/owner">'.csrf().'<input type="hidden" name="op" value="tariff"><label>Общая цена за рабочее место в месяц, ₽<input type="number" min="0.01" max="1000000" step="0.01" name="price" required value="'.h(isset($t['monthly_price_kopecks'])?number_format((int)$t['monthly_price_kopecks']/100,2,'.',''):'').'"></label><label>Пробный период, дней (0 — выключен)<input type="number" min="0" max="90" name="days" value="'.(int)($t['trial_days']??0).'" required></label><label>Пробных мест<input type="number" min="0" max="100" name="seats" value="'.(int)($t['trial_seats']??0).'" required></label><button>Сохранить тариф</button></form></section>';
$html.='<section><h2>Подписки</h2><p>Ручное предоставление доступа без оплаты. Дата окончания — 00:00 UTC указанного дня (03:00 по Москве). Пустая дата отключает доступ. Ранее выданные разрешения действуют до истечения срока.</p>';
$onboarding=new Onboarding(db());
foreach($d['accounts'] as $a){
 $status=$onboarding->forAccount($a['id'],time());
 $diagnostic='<details><summary>Первый запуск · '.$status['completed'].' из 8</summary><ul>';
 foreach(onboardingSteps() as $key=>[$label]){
  $time=$status['steps'][$key];
  $state=in_array($key,$status['offline'],true)?'Давно не на связи':($time?'Подтверждено':'Ожидается');
  $diagnostic.='<li>'.h($label).' · '.h($state).onboardingTime($time).'</li>';
 }
 $diagnostic.='</ul></details>';
 $price=$a['monthly_price_override_kopecks'];
 $accountPrice='<form method="post" action="/owner">'.csrf()
  .'<input type="hidden" name="op" value="account_price"><input type="hidden" name="account" value="'.h($a['id']).'">'
  .'<label>Цена клиента за рабочее место в месяц, ₽<input type="number" min="0.01" max="1000000" step="0.01" name="price" value="'
  .h($price===null?'':number_format((int)$price/100,2,'.','')).'"></label><p>Пустое поле возвращает общую цену.</p><button>Сохранить цену клиента</button></form>';
 $html.='<article><strong>'.h($a['email']).'</strong>'.$accountPrice.'<form method="post" action="/owner">'.csrf().'<input type="hidden" name="op" value="subscription"><input type="hidden" name="account" value="'.h($a['id']).'"><label>Количество рабочих мест<input type="number" min="0" max="100000" name="limit" required value="'.(int)$a['seat_limit'].'"></label><label>Дата окончания доступа (UTC)<input type="date" name="until" value="'.((int)$a['valid_until']>0?h(gmdate('Y-m-d',(int)$a['valid_until'])):'').'"></label><button>Изменить доступ</button></form>'.$diagnostic.'</article>';
}
if($offset>0)$html.='<a href="/owner?offset='.max(0,$offset-50).'">Предыдущие</a> ';
if(count($d['accounts'])===50)$html.='<a href="/owner?offset='.($offset+50).'">Следующие</a>';
$html.='</section><section><h2>Последние заказы (до 50)</h2><p>Тестовые суммы не являются выручкой. Несколько событий по одному заказу требуют сверки.</p>';
foreach($d['orders'] as $o)$html.='<article><strong>'.h($o['email']).'</strong><p>'.h(number_format((int)$o['amount_kopecks']/100,2,',',' ')).' ₽ · '.h($o['mode']).' · '.h($o['status']).' · событий: '.(int)$o['event_count'].'</p><small>'.h($o['id']).'</small></article>';
$html.='</section><section><h2>Последние операции</h2>';
foreach($d['audit'] as $a)$html.='<p>'.h($a['created_at']).' · '.h($a['action_name']).' · '.h($a['target_id']??'тариф').'</p>';
page('Управление сервисом',$html.'</section>');
