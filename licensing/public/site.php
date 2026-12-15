<?php
declare(strict_types=1);
if(($_SERVER['HTTPS']??'')!=='on' && ($_SERVER['HTTPS']??'')!=='1'){http_response_code(403);exit('HTTPS required');}
header('Cache-Control: no-store');
header('X-Content-Type-Options: nosniff');
header('Referrer-Policy: no-referrer');
header("Content-Security-Policy: default-src 'none'; style-src 'self'; script-src 'self'; connect-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'");
ini_set('session.use_strict_mode','1');
session_set_cookie_params(['secure'=>true,'httponly'=>true,'samesite'=>'Lax','path'=>'/']);
session_start();
require_once __DIR__.'/../src/AuthSecurity.php';
require_once __DIR__.'/../src/TrialService.php';
require_once __DIR__.'/../src/SubscriptionAccess.php';
require_once __DIR__.'/../src/account-mail.php';
require_once __DIR__.'/../src/onboarding-view.php';
$_SESSION['csrf']??=bin2hex(random_bytes(32));
function h(string $s): string {return htmlspecialchars($s,ENT_QUOTES|ENT_SUBSTITUTE,'UTF-8');}
function db(): PDO {return new PDO(getenv('CB_DB_DSN'),getenv('CB_DB_USER'),getenv('CB_DB_PASSWORD'),[PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION,PDO::ATTR_EMULATE_PREPARES=>false]);}
function uuid():string {$b=random_bytes(16);$b[6]=chr((ord($b[6])&15)|64);$b[8]=chr((ord($b[8])&63)|128);$x=bin2hex($b);return substr($x,0,8).'-'.substr($x,8,4).'-'.substr($x,12,4).'-'.substr($x,16,4).'-'.substr($x,20);}
function go(string $url):never {header('Location: '.$url,true,303);exit;}
function csrf():string {return '<input type="hidden" name="csrf" value="'.h($_SESSION['csrf']).'">';}
function requireAccount():string {if(!is_string($_SESSION['account']??null))go('/login');$s=(new AuthSecurity(db()))->state($_SESSION['account']);if((int)($s['session_version']??0)!==($_SESSION['session_version']??-1)){$_SESSION=[];go('/login');}return $_SESSION['account'];}
require_once __DIR__.'/../src/site-documents.php';
function passwordField(string $label,string $autocomplete):string{
 return '<label for="account-password">'.h($label).'</label><div class="password-field">'
  .'<input id="account-password" name="password" type="password" minlength="6" maxlength="72" autocomplete="'.h($autocomplete).'" required>'
  .'<button type="button" class="aux-btn" data-password-toggle aria-controls="account-password" hidden>Показать пароль</button></div>';
}
function page(string $title,string $content,bool $accountActions=false):never {
 $nav=isset($_SESSION['account'])?'<a href="/account">Личный кабинет</a>':'<a href="/login">Войти</a><a class="btn" href="/register">Регистрация</a>';
 if(getenv('CB_OWNER_ENABLED')==='1'&&is_string($_SESSION['account']??null)){
  try{
   require_once __DIR__.'/../src/OwnerAdmin.php';
   $pdo=db();$state=(new AuthSecurity($pdo))->state($_SESSION['account']);
   if($state['verified_at']&&(int)$state['session_version']===($_SESSION['session_version']??-1)&&(new OwnerAdmin($pdo))->allowed($_SESSION['account']))$nav.='<a href="/owner">Управление сервисом</a><a href="/account/downloads">Загрузки</a>';
  }catch(Throwable $e){}
 }
 header('Content-Type: text/html; charset=utf-8');
 $home=parse_url($_SERVER['REQUEST_URI'],PHP_URL_PATH)==='/';
 echo '<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>'.h($title).' — Call Bridge</title><link rel="stylesheet" href="/site.css?v=43">'.(($accountActions||$home||str_contains($content,'id="onboarding"'))?'<script defer src="/site-motion.js?v=42"></script>':'').'</head><body class="'.($home?'landing':'workspace').'"><header><a class="brand" href="/"><span class="brand-mark" aria-hidden="true">≋</span>Call<span>Bridge</span></a><nav><a href="/#features">Возможности</a><a href="/#how">Как работает</a><a href="/#pricing">Подписка</a>'.$nav.'</nav></header><main>'.$content.'</main><footer class="site-footer"><span>Call Bridge</span>'.siteDocumentLinks().'</footer></body></html>';exit;
}
$path=parse_url($_SERVER['REQUEST_URI'],PHP_URL_PATH);
$method=$_SERVER['REQUEST_METHOD'];
if(isset(SITE_DOCUMENTS[$path])){
 if($method!=='GET'){header('Allow: GET');http_response_code(405);exit;}
 $document=siteDocument($path);
 if($document===null){http_response_code(404);page('Не найдено','<h1>Страница не найдена</h1>');}
 $title=SITE_DOCUMENTS[$path][0];
 $content='<article class="legal-document"><h1>'.h($title).'</h1>';
 $paragraphs=preg_split('/\R\s*\R/u',$document);
 foreach($paragraphs as $index=>$paragraph){
  if($index===0 && preg_match('/^(Политика обработки|Публичная оферта)/u',$paragraph))continue;
  $tag=preg_match('/^\d+\. [^\r\n]+$/u',$paragraph)?'h2':'p';
  $content.='<'.$tag.'>'.nl2br(h($paragraph),false).'</'.$tag.'>';
 }
 page($title,$content.'</article>');
}

if(in_array($path,['/verify-email','/resend-verification','/forgot-password','/reset-password'],true)){require __DIR__.'/../src/account-security-page.php';exit;}
if($path==='/device'){
 if(getenv('CB_DEVICE_ACTIVATION_ENABLED')!=='1'){http_response_code(404);page('Не найдено','<h1>Функция отключена</h1>');}
 $request=$method==='POST'?($_POST['id']??''):($_GET['id']??'');
 if(!is_string($request)||!preg_match('/^[a-f0-9]{64}$/D',$request)){http_response_code(400);page('Ошибка','<h1>Неверный запрос подключения</h1>');}
 if(!isset($_SESSION['account'])){$_SESSION['device_return']=$request;go('/login');}
 $id=requireAccount();
 if($method==='POST'){
  if(!is_string($_POST['csrf']??null)||!hash_equals($_SESSION['csrf'],$_POST['csrf'])){http_response_code(403);page('Ошибка','<h1>Сессия устарела</h1>');}
  if(($_POST['op']??null)==='switch-account'){
   session_regenerate_id(true);
   $_SESSION=['device_return'=>$request];
   go('/login');
  }
  try{(new DeviceActivation(db()))->approve($request,$id);page('Подключение','<h1>Подключение подтверждено</h1><p>Вернитесь в Call Bridge Server. Можно закрыть вкладку.</p>');}catch(Throwable $e){page('Ошибка','<h1>Не удалось подтвердить подключение</h1><p>Проверьте подписку, email и срок действия запроса.</p>');}
 }
 if($method!=='GET'){http_response_code(405);exit;}
 try{
  $account=db()->prepare('SELECT email FROM accounts WHERE id=?');
  $account->execute([$id]);
  $email=$account->fetchColumn();
 }catch(PDOException $e){http_response_code(503);page('Ошибка','<h1>Не удалось проверить аккаунт</h1><p>Повторите попытку позже.</p>');}
 if(!is_string($email)){unset($_SESSION['account']);$_SESSION['device_return']=$request;go('/login');}
 page('Подключение','<h1>Подключить Call Bridge Server?</h1><p>Аккаунт для подключения: <strong>'.h($email).'</strong></p><p>Подтверждайте запрос, если вы начали его в локальной программе. Сверьте последние 8 символов: <strong>'.h(substr($request,-8)).'</strong>.</p><form method="post" action="/device">'.csrf().'<input type="hidden" name="id" value="'.h($request).'"><button class="btn">Подтвердить подключение</button> <button class="secondary-btn" name="op" value="switch-account">Войти в другой аккаунт</button></form>');
}
if($path==='/account/start'){require __DIR__.'/../src/client-pilot-page.php';exit;}
if($path==='/account/downloads'){require __DIR__.'/../src/download-page.php';exit;}
if($path==='/feedback'){require __DIR__.'/../src/feedback-page.php';exit;}
if($path==='/owner/feedback'){require __DIR__.'/../src/owner-feedback-page.php';exit;}
if($path==='/account/billing'){require __DIR__.'/../src/billing-page.php';exit;}
if($path==='/owner'){require __DIR__.'/../src/owner-page.php';exit;}
$error='';$code=null;
try{
 if($method==='POST'){
  if(!is_string($_POST['csrf']??null)||!hash_equals($_SESSION['csrf'],$_POST['csrf'])){http_response_code(403);page('Ошибка','<h1>Сессия устарела</h1><p>Обновите страницу.</p>');}
  if(in_array($path,['/register','/login'],true)){
   $email=strtolower(trim(is_string($_POST['email']??null)?$_POST['email']:''));$pass=is_string($_POST['password']??null)?$_POST['password']:'';
   if(!filter_var($email,FILTER_VALIDATE_EMAIL)||strlen($email)>254||!AuthSecurity::passwordAllowed($pass))throw new DomainException('Проверьте email и пароль. В пароле должно быть не менее 6 символов.');
   $pdo=db();$security=new AuthSecurity($pdo);
   if(!$security->allow('auth-ip-'.$path,$_SERVER['REMOTE_ADDR']??'unknown',30,900)||!$security->allow('auth-email-'.$path,$email,8,900))throw new DomainException('Слишком много попыток. Повторите позднее.');
   if($path==='/register'){
    if(getenv('CB_OPEN_REGISTRATION')!=='1')throw new DomainException('Регистрация сейчас недоступна.');
    $id=uuid();$pdo->beginTransaction();
    try{$q=$pdo->prepare('INSERT INTO accounts(id,email,password_hash) VALUES(?,?,?)');$q->execute([$id,$email,password_hash($pass,PASSWORD_DEFAULT)]);
    $q=$pdo->prepare('INSERT INTO subscriptions(account_id,seat_limit,valid_until) VALUES(?,0,0)');$q->execute([$id]);$pdo->commit();}
    catch(Throwable $e){if($pdo->inTransaction())$pdo->rollBack();throw $e;}
   }else{
    $q=$pdo->prepare('SELECT id,password_hash FROM accounts WHERE email=?');$q->execute([$email]);$row=$q->fetch(PDO::FETCH_ASSOC);
    if(!$row||!password_verify($pass,$row['password_hash']))throw new DomainException('Неверный email или пароль.');
    $id=$row['id'];
   }
   $state=$security->state($id);if($path==='/register'){try{sendAccountMail($email,'verify',$security->issue($id,'verify'));}catch(Throwable $e){}}
   $deviceReturn=$_SESSION['device_return']??null;session_regenerate_id(true);$_SESSION=['account'=>$id,'session_version'=>(int)$state['session_version'],'csrf'=>bin2hex(random_bytes(32))];if(is_string($deviceReturn)&&preg_match('/^[a-f0-9]{64}$/D',$deviceReturn))go('/device?id='.$deviceReturn);go('/account');
  }
  if($path==='/logout'){$_SESSION=[];session_destroy();setcookie(session_name(),'', ['expires'=>time()-3600,'path'=>'/','secure'=>true,'httponly'=>true,'samesite'=>'Lax']);go('/');}
  if($path==='/account/code'){
   $id=requireAccount();$pdo=db();if(!(new AuthSecurity($pdo))->state($id)['verified_at'])throw new DomainException('Подтвердите email перед активацией.');$pdo->beginTransaction();
   try{
    $raw=(new SubscriptionAccess($pdo))->get($id,true);
    $s=$raw?SubscriptionAccess::effective($raw,time()):false;
    if(!$s||(int)$s['seat_limit']<1||(int)$s['valid_until']<=time())throw new DomainException('Для активации необходима действующая подписка.');
    $q=$pdo->prepare('DELETE FROM activation_codes WHERE account_id=? AND used_at IS NULL');$q->execute([$id]);
    $code=bin2hex(random_bytes(32));$q=$pdo->prepare('INSERT INTO activation_codes(code_hash,account_id,expires_at) VALUES(?,?,?)');$q->execute([hash('sha256',$code),$id,time()+600]);$pdo->commit();
   }catch(Throwable $e){if($pdo->inTransaction())$pdo->rollBack();throw $e;}
   $path='/account';
  }else {http_response_code(404);page('Не найдено','<h1>Страница не найдена</h1>');}
 }elseif($method!=='GET'){http_response_code(405);page('Ошибка','<h1>Метод не поддерживается</h1>');}
}catch(DomainException $e){$error=$e->getMessage();if($path==='/account/code')$path='/account';}
catch(Throwable $e){$error='Операция не выполнена. Проверьте данные или повторите позднее.';if($path==='/account/code')$path='/account';}
$notice=$error!==''?'<p class="notice" role="alert">'.h($error).'</p>':'';
if($path==='/'){
 require_once __DIR__.'/../src/BillingService.php';
 $price=0;
 try{$price=(new BillingService(db()))->unitPrice();}catch(PDOException){}
 $priceLabel=$price>0
  ?number_format($price/100,$price%100===0?0:2,',',' ').' ₽ за рабочее место в месяц'
  :'Стоимость доступна в личном кабинете';
 $cta=isset($_SESSION['account'])?'<a class="btn" href="/account">Личный кабинет</a>':(getenv('CB_OPEN_REGISTRATION')==='1'?'<a class="btn" href="/register">Создать аккаунт</a>':'<a class="btn" href="/login">Войти в кабинет</a>');
 page('Локальное рабочее пространство организации',<<<'HTML'
<section class="hero"><div class="hero-copy"><p class="eyebrow"><span class="dot"></span> CALL BRIDGE / РАБОЧАЯ СРЕДА ДЛЯ БИЗНЕСА</p><h1>Вся работа компании.<br>В одном браузере.</h1><p class="lead">Звонки, клиенты, CRM, чаты, файлы и задачи — на вашем сервере.</p>
HTML
 .$cta.<<<'HTML'
 <a class="secondary-btn" href="#features">Возможности ↓</a></div>
 <div class="signal-stage" aria-label="Пример рабочего пространства Call Bridge">
 <div class="orbit o1" aria-hidden="true"></div><div class="orbit o2" aria-hidden="true"></div><div class="signal-follower" aria-hidden="true"></div>
 <div class="demo product-preview"><div class="preview-top"><span class="preview-dots" aria-hidden="true">● ● ●</span><strong>Call Bridge Workspace</strong><small>ПРИМЕР</small></div>
 <div class="preview-layout"><div class="preview-sidebar"><b>Рабочий стол</b><span>Звонки</span><span>Клиенты</span><span>CRM</span><span>Мессенджер</span><span>Файлы</span><span>Задачи</span></div>
 <div class="preview-content"><div class="preview-heading"><strong>Рабочий день</strong><small>Локальная сеть</small></div><div class="preview-cards">
 <div class="preview-tile tile-call"><small>ВХОДЯЩИЙ ЗВОНОК</small><strong>+7 (900) 000-00-00</strong><span>Отдел продаж</span></div>
 <div class="preview-tile tile-client"><small>КЛИЕНТЫ · EXCEL</small><strong>Карточка клиента</strong><span>Ответственный: Александр</span></div>
 <div class="preview-tile tile-chat"><small>МЕССЕНДЖЕР</small><strong>Команда продаж</strong><span>Личные и групповые чаты</span></div>
 <div class="preview-tile tile-task"><small>ЗАДАЧИ</small><strong>Рабочие поручения</strong><span>Сроки, повторы и напоминания</span></div>
 </div><div class="preview-crm"><span>CRM</span><strong>Контакт или лид по номеру звонящего</strong></div></div></div>
 <div class="preview-footer"><span class="dot"></span> Рабочие данные на сервере организации</div></div>
 <div class="floating-note"><span class="dot"></span> Без внешнего облака для рабочих данных</div>
 </div></section>
<div class="platform-strip"><span>Рабочее пространство в браузере</span><strong>Android</strong><strong>Windows</strong><strong>Chrome</strong><strong>Edge</strong><strong>Яндекс Браузер</strong></div>
<section id="features" class="feature-section"><p class="eyebrow">01 / ЕДИНАЯ СРЕДА</p><h2 class="section-title">Все инструменты рядом.</h2><p class="interaction-hint">Наведите курсор или нажмите, чтобы узнать больше.</p><div class="module-deck"><details class="module-card module-call" data-module="call"><summary><span class="module-symbol" aria-hidden="true">01</span><span>Звонки</span><span class="module-plus" aria-hidden="true">+</span></summary><div class="module-description"><strong>Знайте, кто звонит, ещё до ответа.</strong><p>Call Bridge показывает входящий SIM-звонок и ищет клиента в локальной базе. При включённом управлении звонками можно ответить, отклонить или завершить вызов с компьютера.</p></div></details>
<details class="module-card module-client" data-module="client"><summary><span class="module-symbol" aria-hidden="true">02</span><span>Клиенты</span><span class="module-plus" aria-hidden="true">+</span></summary><div class="module-description"><strong>Клиент уже найден</strong><p>Поиск по Excel внутри вашей сети: имя, компания, ответственный и примечания.</p></div></details>
<details class="module-card module-crm" data-module="crm"><summary><span class="module-symbol" aria-hidden="true">03</span><span>CRM</span><small>ИНТЕГРАЦИЯ</small><span class="module-plus" aria-hidden="true">+</span></summary><div class="module-description"><strong>Вся информация рядом</strong><p>Подключите свою CRM через поддерживаемую интеграцию. Call Bridge ищет клиента по номеру звонящего и позволяет открыть найденную карточку из окна звонка.</p></div></details>
<details class="module-card module-chat" data-module="chat"><summary><span class="module-symbol" aria-hidden="true">04</span><span>Мессенджер</span><span class="module-plus" aria-hidden="true">+</span></summary><div class="module-description"><strong>Команда на связи</strong><p>Личные и групповые чаты команды с историей и статусами доставки и прочтения.</p></div></details>
<details class="module-card module-files" data-module="files"><summary><span class="module-symbol" aria-hidden="true">05</span><span>Файлы</span><span class="module-plus" aria-hidden="true">+</span></summary><div class="module-description"><strong>Документы под рукой</strong><p>Рабочие файлы передаются через локальный шлюз. Карточку клиента можно отправить коллеге в чат.</p></div></details>
<details class="module-card module-task" data-module="task"><summary><span class="module-symbol" aria-hidden="true">06</span><span>Задачи</span><span class="module-plus" aria-hidden="true">+</span></summary><div class="module-description"><strong>От разговора к результату</strong><p>Назначайте поручения себе или коллеге. Используйте напоминания, повторы, шаблоны и чек-листы. Из карточки звонка можно сохранить итог и запланировать перезвон.</p></div></details></div></section>
<section id="scenario" class="story-section"><p class="eyebrow">02 / РАБОЧИЙ ДЕНЬ</p><h2 class="section-title">От звонка к результату.</h2><p class="interaction-hint">Пример рабочего дня с Call Bridge.</p><div class="story-layout"><div class="story-steps"><div class="story-step" data-story="call"><h3>Знайте, кто звонит, ещё до ответа.</h3><p>Call Bridge показывает входящий SIM-звонок и ищет клиента в локальной базе. При включённом управлении звонками можно ответить, отклонить или завершить вызов с компьютера.</p><div class="story-fallback tile-call"><strong>+7 (900) 000-00-00</strong><small>Входящий звонок · Отдел продаж</small></div></div>
<div class="story-step" data-story="client"><h3>Клиент уже найден</h3><p>Поиск по Excel внутри вашей сети: имя, компания, ответственный и примечания.</p><div class="story-fallback tile-client"><strong>Карточка клиента</strong><small>Александр · Ответственный менеджер</small></div></div>
<div class="story-step" data-story="crm"><p class="eyebrow">03 / CRM</p><h3>Вся информация рядом</h3><p>Подключите свою CRM через поддерживаемую интеграцию. Call Bridge ищет клиента по номеру звонящего и позволяет открыть найденную карточку из окна звонка.</p><div class="story-fallback tile-crm"><strong>CRM · Карточка контакта</strong><small>Открыть карточку в CRM</small></div></div>
<div class="story-step" data-story="chat"><h3>Команда на связи</h3><p>Личные и групповые чаты команды с историей и статусами доставки и прочтения.</p><div class="story-fallback tile-chat"><strong>Команда продаж</strong><small>Уточните наличие для клиента</small></div></div>
<div class="story-step" data-story="files"><h3>Документы под рукой</h3><p>Рабочие файлы передаются через локальный шлюз. Карточку клиента можно отправить коллеге в чат.</p><div class="story-fallback tile-files"><strong>Предложение.pdf</strong><small>Документ в локальной сети</small></div></div>
<div class="story-step" data-story="task"><h3>От разговора к результату</h3><p>Назначайте поручения себе или коллеге. Используйте напоминания, повторы, шаблоны и чек-листы. Из карточки звонка можно сохранить итог и запланировать перезвон.</p><div class="story-fallback tile-task"><strong>Подготовить предложение</strong><small>Ответственный: Александр</small></div></div></div><div class="story-sticky" aria-hidden="true"><div class="story-window"><div class="preview-top"><span class="preview-dots">● ● ●</span><strong>Call Bridge Workspace</strong><small>ПРИМЕР</small></div><div class="story-screen tile-call" data-screen="call"><small>Звонки</small><div class="story-visual-symbol" aria-hidden="true">01</div><strong>+7 (900) 000-00-00</strong><span>Входящий звонок · Отдел продаж</span><div class="story-lines" aria-hidden="true"><i></i><i></i><i></i></div></div>
<div class="story-screen tile-client" data-screen="client" hidden><small>Клиенты</small><div class="story-visual-symbol" aria-hidden="true">02</div><strong>Карточка клиента</strong><span>Александр · Ответственный менеджер</span><div class="story-lines" aria-hidden="true"><i></i><i></i><i></i></div></div>
<div class="story-screen tile-crm" data-screen="crm" hidden><small>CRM</small><div class="story-visual-symbol" aria-hidden="true">03</div><strong>CRM · Карточка контакта</strong><span>Карточка в вашей CRM</span><div class="story-lines" aria-hidden="true"><i></i><i></i><i></i></div></div>
<div class="story-screen tile-chat" data-screen="chat" hidden><small>Мессенджер</small><div class="story-visual-symbol" aria-hidden="true">04</div><strong>Команда продаж</strong><span>Уточните наличие для клиента</span><div class="story-lines" aria-hidden="true"><i></i><i></i><i></i></div></div>
<div class="story-screen tile-files" data-screen="files" hidden><small>Файлы</small><div class="story-visual-symbol" aria-hidden="true">05</div><strong>Предложение.pdf</strong><span>Документ в локальной сети</span><div class="story-lines" aria-hidden="true"><i></i><i></i><i></i></div></div>
<div class="story-screen tile-task" data-screen="task" hidden><small>Задачи</small><div class="story-visual-symbol" aria-hidden="true">06</div><strong>Подготовить предложение</strong><span>Ответственный: Александр</span><div class="story-lines" aria-hidden="true"><i></i><i></i><i></i></div></div><div class="story-progress"><span data-progress="call" class="current"></span><span data-progress="client"></span><span data-progress="crm"></span><span data-progress="chat"></span><span data-progress="files"></span><span data-progress="task"></span></div><div class="preview-footer"><span class="dot"></span> Рабочие данные на сервере организации</div></div></div></div></section>
<section class="feature-section telephony"><p class="eyebrow">03 / ВАША ТЕЛЕФОНИЯ</p><h2 class="section-title">Для бизнеса без смены телефонии</h2><div class="grid"><article><span class="feature-icon module-call" aria-hidden="true">01</span><h3>Обычные SIM-карты</h3><p>Не требуется переход на IP-телефонию.</p></article><article><span class="feature-icon module-client" aria-hidden="true">02</span><h3>Гибкое распределение</h3><p>Один телефон на несколько рабочих мест или несколько телефонов на одно.</p></article><article><span class="feature-icon module-chat" aria-hidden="true">03</span><h3>Локальные данные</h3><p>Рабочие данные хранятся на локальном шлюзе. Если вы подключили CRM, шлюз передаёт номер звонящего в выбранную систему для поиска клиента.</p></article></div></section>
<section class="privacy-section"><p class="eyebrow">04 / ВАША ИНФРАСТРУКТУРА</p><h2 class="section-title">Ваш бизнес. Ваши данные.</h2><div class="privacy-points"><span>Локальный сервер</span><span>Без внешнего облака для рабочих данных</span><span>Телефоны без лицензионного лимита</span></div></section>
<section id="how" class="feature-section"><p class="eyebrow">05 / ПОДКЛЮЧЕНИЕ</p><h2 class="section-title">Три компонента. Единая среда.</h2><div class="grid steps"><article><small>ШАГ 01</small><h3>Call Bridge Server</h3><p>Установите локальный шлюз на компьютер компании и настройте лицензию.</p></article><article><small>ШАГ 02</small><h3>Call Bridge Android</h3><p>Подключите Android по QR и разрешите определение звонков. Управление вызовами и уведомления MAX/VK включаются в приложении по желанию.</p></article><article><small>ШАГ 03</small><h3>Call Bridge Widget</h3><p>Подключите рабочие места и настройте, какие звонки видит каждый менеджер.</p></article></div></section>
<section id="pricing" class="pricing-panel"><div><p class="eyebrow">06 / ПОДПИСКА</p><h2 class="section-title">Единая подписка</h2><p>Один аккаунт компании. Количество телефонов не ограничено лицензией. Все будущие функциональные обновления входят в единую подписку.</p></div><article><p>✓ Телефоны отдельно не тарифицируются</p><p>✓ Локальный сервер включён</p><p>✓ Без платных функциональных модулей</p><p><strong>
HTML
 .h($priceLabel).<<<'HTML'
</strong></p></article></section>
<section class="faq feature-section"><p class="eyebrow">07 / ВОПРОСЫ</p><h2 class="section-title">Частые вопросы</h2><details><summary>Нужно ли менять номер телефона?</summary><p>Нет, Call Bridge рассчитан на обычные входящие SIM-звонки Android.</p></details><details><summary>Передаётся ли запись разговора?</summary><p>Звук и микрофон остаются на телефоне. Call Bridge не записывает разговор. Управление вызовом с компьютера доступно, если на Android включён соответствующий режим.</p></details><details><summary>Как увидеть уведомления MAX и VK?</summary><p>Разрешите Call Bridge доступ к уведомлениям на подключённом Android. Виджет покажет, где есть активные уведомления, и откроет веб-версию сервиса. Текст сообщений и имена отправителей на компьютер не передаются.</p></details><details><summary>Как подключить свою CRM?</summary><p>Доступные подключения указаны в локальной панели Call Bridge. Для других CRM требуется отдельная интеграция. Поиск клиентов по Excel доступен и без подключения CRM.</p></details><details><summary>Где хранится база клиентов?</summary><p>В вашей компании. Сайт управляет аккаунтом и лицензированием, а не содержимым клиентской базы.</p></details><details><summary>Можно ли уже скачать программу?</summary><p>Установщик Windows, приложение Android и виджет доступны с действующей подпиской. Войдите в личный кабинет и откройте «Начало работы».</p></details></section>
HTML
 );
}
if(in_array($path,['/login','/register'],true)){
 $register=$path==='/register';$title=$register?'Регистрация':'Вход';
 page($title,'<section class="auth"><h1>'.$title.'</h1>'.$notice.'<form method="post" action="'.h($path).'">'.csrf().'<label>Email<input name="email" type="email" autocomplete="email" required maxlength="254"></label>'.passwordField('Пароль',$register?'new-password':'current-password').'<button class="btn">'.$title.'</button></form><p>'.($register?'<a href="/login">Уже есть аккаунт? Войти</a>':'<a href="/register">Создать аккаунт</a> · <a href="/forgot-password">Забыли пароль?</a>').'</p></section>',true);
}
if($path==='/account'||($path==='/account/onboarding'&&$method==='GET')){
 $id=requireAccount();
 try{$pdo=db();$verified=(bool)(new AuthSecurity($pdo))->state($id)['verified_at'];if($verified&&$method==='GET'){(new TrialService($pdo))->claim($id);}$q=$pdo->prepare('SELECT a.email,s.seat_limit,s.valid_until FROM accounts a LEFT JOIN '.SubscriptionAccess::relation().' s ON s.account_id=a.id WHERE a.id=?');$q->execute([$id]);$s=$q->fetch(PDO::FETCH_ASSOC);if(!$s){$_SESSION=[];go('/login');}
 $limit=(int)$s['seat_limit'];$active=$limit>0&&(int)$s['valid_until']>time();
 $wizard=onboardingView((new Onboarding($pdo))->forAccount($id,time()),$verified,$active);
 if($path==='/account/onboarding'){header('Content-Type: text/html; charset=utf-8');echo $wizard;exit;}
 $q=$pdo->prepare('SELECT COUNT(*) FROM seat_leases l JOIN installations i ON i.id=l.installation_id WHERE i.account_id=? AND l.expires_at>?');$q->execute([$id,time()]);$used=(int)$q->fetchColumn();
 $codeHtml=$code===null?'':'<div class="notice"><strong>Код активации действует 10 минут</strong><input readonly value="'.h($code).'"><p>Скопируйте код сейчас. Повторно он не показывается.</p></div>';
 page('Личный кабинет','<h1>Личный кабинет</h1>'.($active&&$verified?'<p><a class="btn" href="/account/start">Загрузки и инструкции</a></p>':'').$wizard.'<p><a class="aux-btn" href="/account/billing">Подписка и заказы</a></p><p>'.h($s['email']).'</p>'.$notice.'<div class="grid"><article><small>Подписка</small><h2>'.($active?'Активна':'Не активна').'</h2></article><article><small>Лицензировано рабочих мест</small><h2>'.($active?$limit:0).'</h2></article><article><small>Действующих разрешений</small><h2>'.$used.'</h2></article></div><section><h2>Активация локальной программы</h2><p>Действует до: '.($active?h(gmdate('d.m.Y H:i',(int)$s['valid_until']).' UTC'):'—').'</p>'.$codeHtml.($active&&$verified?'<form method="post" action="/account/code">'.csrf().'<button class="btn">Получить код активации</button></form>':'<p>Для активации необходимы подтверждённый email и действующая подписка.</p>').'</section><form method="post" action="/logout">'.csrf().'<button>Выйти</button></form>');
 }catch(Throwable $e){http_response_code(503);page('Ошибка','<h1>Кабинет временно недоступен</h1>');}
}
http_response_code(404);page('Не найдено','<h1>Страница не найдена</h1>');
