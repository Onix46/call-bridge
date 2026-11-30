<?php
declare(strict_types=1);
if(($_SERVER['HTTPS']??'')!=='on' && ($_SERVER['HTTPS']??'')!=='1'){http_response_code(403);exit('HTTPS required');}
header('Cache-Control: no-store');
header('X-Content-Type-Options: nosniff');
header('Referrer-Policy: no-referrer');
header("Content-Security-Policy: default-src 'none'; style-src 'self'; script-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'");
ini_set('session.use_strict_mode','1');
session_set_cookie_params(['secure'=>true,'httponly'=>true,'samesite'=>'Lax','path'=>'/']);
session_start();
require_once __DIR__.'/../src/AuthSecurity.php';
require_once __DIR__.'/../src/TrialService.php';
require_once __DIR__.'/../src/account-mail.php';
$_SESSION['csrf']??=bin2hex(random_bytes(32));
function h(string $s): string {return htmlspecialchars($s,ENT_QUOTES|ENT_SUBSTITUTE,'UTF-8');}
function db(): PDO {return new PDO(getenv('CB_DB_DSN'),getenv('CB_DB_USER'),getenv('CB_DB_PASSWORD'),[PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION,PDO::ATTR_EMULATE_PREPARES=>false]);}
function uuid():string {$b=random_bytes(16);$b[6]=chr((ord($b[6])&15)|64);$b[8]=chr((ord($b[8])&63)|128);$x=bin2hex($b);return substr($x,0,8).'-'.substr($x,8,4).'-'.substr($x,12,4).'-'.substr($x,16,4).'-'.substr($x,20);}
function go(string $url):never {header('Location: '.$url,true,303);exit;}
function csrf():string {return '<input type="hidden" name="csrf" value="'.h($_SESSION['csrf']).'">';}
function requireAccount():string {if(!is_string($_SESSION['account']??null))go('/login');$s=(new AuthSecurity(db()))->state($_SESSION['account']);if((int)($s['session_version']??0)!==($_SESSION['session_version']??-1)){$_SESSION=[];go('/login');}return $_SESSION['account'];}
function page(string $title,string $content):never {
 $nav=isset($_SESSION['account'])?'<a href="/account">Личный кабинет</a>':'<a href="/login">Войти</a><a class="btn" href="/register">Регистрация</a>';
 if(getenv('CB_OWNER_ENABLED')==='1'&&is_string($_SESSION['account']??null)){
  try{
   require_once __DIR__.'/../src/OwnerAdmin.php';
   $pdo=db();$state=(new AuthSecurity($pdo))->state($_SESSION['account']);
   if($state['verified_at']&&(int)$state['session_version']===($_SESSION['session_version']??-1)&&(new OwnerAdmin($pdo))->allowed($_SESSION['account']))$nav.='<a href="/owner">Управление сервисом</a>';
  }catch(Throwable $e){}
 }
 header('Content-Type: text/html; charset=utf-8');
 $home=parse_url($_SERVER['REQUEST_URI'],PHP_URL_PATH)==='/';
 echo '<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>'.h($title).' — Call Bridge</title><link rel="stylesheet" href="/site.css?v=38">'.($home?'<script defer src="/site-motion.js?v=38"></script>':'').'</head><body class="'.($home?'landing':'workspace').'"><header><a class="brand" href="/"><span class="brand-mark" aria-hidden="true">≋</span>Call<span>Bridge</span></a><nav><a href="/#features">Возможности</a><a href="/#how">Как работает</a><a href="/#pricing">Тарифы</a>'.$nav.'</nav></header><main>'.$content.'</main><footer>Call Bridge · Локальные данные, независимые лицензии · Тестовая версия</footer></body></html>';exit;
}
$path=parse_url($_SERVER['REQUEST_URI'],PHP_URL_PATH);
$method=$_SERVER['REQUEST_METHOD'];
if(in_array($path,['/verify-email','/resend-verification','/forgot-password','/reset-password'],true)){require __DIR__.'/../src/account-security-page.php';exit;}
if($path==='/device'){
 if(getenv('CB_DEVICE_ACTIVATION_ENABLED')!=='1'){http_response_code(404);page('Не найдено','<h1>Функция отключена</h1>');}
 $request=$method==='POST'?($_POST['id']??''):($_GET['id']??'');
 if(!is_string($request)||!preg_match('/^[a-f0-9]{64}$/D',$request)){http_response_code(400);page('Ошибка','<h1>Неверный запрос подключения</h1>');}
 if(!isset($_SESSION['account'])){$_SESSION['device_return']=$request;go('/login');}
 $id=requireAccount();
 if($method==='POST'){
  if(!is_string($_POST['csrf']??null)||!hash_equals($_SESSION['csrf'],$_POST['csrf'])){http_response_code(403);page('Ошибка','<h1>Сессия устарела</h1>');}
  try{(new DeviceActivation(db()))->approve($request,$id);page('Подключение','<h1>Подключение подтверждено</h1><p>Вернитесь в Call Bridge Server. Можно закрыть вкладку.</p>');}catch(Throwable $e){page('Ошибка','<h1>Не удалось подтвердить подключение</h1><p>Проверьте подписку, email и срок действия запроса.</p>');}
 }
 if($method!=='GET'){http_response_code(405);exit;}
 page('Подключение','<h1>Подключить Call Bridge Server?</h1><p>Подтверждайте только запрос, который вы сами начали в локальной программе. Сверьте последние 8 символов: <strong>'.h(substr($request,-8)).'</strong>.</p><form method="post" action="/device">'.csrf().'<input type="hidden" name="id" value="'.h($request).'"><button class="btn">Подтвердить подключение</button></form>');
}
if($path==='/account/billing'){require __DIR__.'/../src/billing-page.php';exit;}
if($path==='/owner'){require __DIR__.'/../src/owner-page.php';exit;}
$error='';$code=null;
try{
 if($method==='POST'){
  if(!is_string($_POST['csrf']??null)||!hash_equals($_SESSION['csrf'],$_POST['csrf'])){http_response_code(403);page('Ошибка','<h1>Сессия устарела</h1><p>Обновите страницу.</p>');}
  if(in_array($path,['/register','/login'],true)){
   $email=strtolower(trim(is_string($_POST['email']??null)?$_POST['email']:''));$pass=is_string($_POST['password']??null)?$_POST['password']:'';
   if(!filter_var($email,FILTER_VALIDATE_EMAIL)||strlen($email)>254||strlen($pass)>72||strlen($pass)<12)throw new DomainException('Проверьте email и пароль (12–72 байта).');
   $pdo=db();$security=new AuthSecurity($pdo);
   if(!$security->allow('auth-ip-'.$path,$_SERVER['REMOTE_ADDR']??'unknown',30,900)||!$security->allow('auth-email-'.$path,$email,8,900))throw new DomainException('Слишком много попыток. Повторите позднее.');
   if($path==='/register'){
    if(getenv('CB_OPEN_REGISTRATION')!=='1')throw new DomainException('Регистрация пока закрыта: идёт тестирование.');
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
    $q=$pdo->prepare('SELECT seat_limit,valid_until FROM subscriptions WHERE account_id=? FOR UPDATE');$q->execute([$id]);$s=$q->fetch(PDO::FETCH_ASSOC);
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
 $cta=isset($_SESSION['account'])?'<a class="btn" href="/account">Личный кабинет</a>':(getenv('CB_OPEN_REGISTRATION')==='1'?'<a class="btn" href="/register">Создать аккаунт</a>':'<a class="btn" href="/login">Войти в кабинет</a>');
 page('Локальное рабочее пространство организации',<<<'HTML'
<section class="hero"><div class="hero-copy"><p class="eyebrow"><span class="dot"></span> CALL BRIDGE / РАБОЧАЯ СРЕДА ДЛЯ БИЗНЕСА</p><h1>Вся работа компании.<br>В одном браузере.</h1><p class="lead">Локальный рабочий контур организации: звонки, клиентская база, карточки клиентов, CRM, общение команды и задачи. Ваше рабочее пространство — на вашем сервере, без внешнего облака для рабочих данных.</p>
HTML
 .$cta.<<<'HTML'
 <a class="secondary-btn" href="#features">Возможности ↓</a><p class="pilot-note">Пилот: звонки и поиск по Excel. Остальные модули — в плане развития.</p></div>
 <div class="signal-stage" aria-label="Концепция единого рабочего пространства Call Bridge">
 <div class="orbit o1" aria-hidden="true"></div><div class="orbit o2" aria-hidden="true"></div><div class="signal-follower" aria-hidden="true"></div>
 <div class="demo product-preview"><div class="preview-top"><span class="preview-dots" aria-hidden="true">● ● ●</span><strong>Call Bridge Workspace</strong><small>КОНЦЕПЦИЯ</small></div>
 <div class="preview-layout"><div class="preview-sidebar"><b>Рабочий стол</b><span>Звонки</span><span>Клиенты</span><span>CRM</span><span>Мессенджер</span><span>Файлы</span><span>Задачи</span></div>
 <div class="preview-content"><div class="preview-heading"><strong>Рабочий день</strong><small>Локальная сеть</small></div><div class="preview-cards">
 <div class="preview-tile tile-call"><small>ВХОДЯЩИЙ ЗВОНОК</small><strong>+7 (900) 000-00-00</strong><span>Отдел продаж</span></div>
 <div class="preview-tile tile-client"><small>КЛИЕНТЫ · EXCEL</small><strong>Карточка клиента</strong><span>Ответственный: Александр</span></div>
 <div class="preview-tile tile-chat"><small>МЕССЕНДЖЕР · В ПЛАНЕ</small><strong>Команда продаж</strong><span>Обсуждения и файлы</span></div>
 <div class="preview-tile tile-task"><small>ЗАДАЧИ · В ПЛАНЕ</small><strong>Рабочие поручения</strong><span>Сроки и ответственные</span></div>
 </div><div class="preview-crm"><span>CRM · В ПЛАНЕ</span><strong>Связь с вашей системой</strong></div></div></div>
 <div class="preview-footer"><span class="dot"></span> Рабочие данные на сервере организации</div></div>
 <div class="floating-note"><span class="dot"></span> Без внешнего облака для рабочих данных</div>
 </div></section>
<div class="platform-strip"><span>Рабочее пространство в браузере</span><strong>Android</strong><strong>Windows</strong><strong>Chrome</strong><strong>Edge</strong><strong>Яндекс Браузер</strong></div>
<section id="features" class="feature-section"><p class="eyebrow">01 / ЕДИНАЯ СРЕДА</p><h2 class="section-title">Все инструменты рядом.<br>Один рабочий контур.</h2><p class="section-intro">Развиваем единую локальную систему, в которой сотруднику не приходится переключаться между разрозненными программами.</p><div class="grid module-grid">
<article><span class="feature-icon module-call">01</span><small class="module-state">ПИЛОТ</small><h3>Входящие звонки</h3><p>Информация о звонящем в браузерном виджете. Обычные SIM-карты, независимые телефоны и гибкое распределение между сотрудниками.</p></article>
<article><span class="feature-icon module-client">02</span><small class="module-state">ПИЛОТ</small><h3>Клиентская база Excel</h3><p>Локальный поиск клиента по номеру, отображение имени, компании, ответственного и примечаний.</p></article>
<article><span class="feature-icon module-client">03</span><small class="module-state">РАЗВИТИЕ</small><h3>Карточка клиента и CRM</h3><p>Расширенная карточка и интеграция с вашей CRM через локальные адаптеры.</p></article>
<article><span class="feature-icon module-chat">04</span><small class="module-state">В ПЛАНЕ</small><h3>Внутренний мессенджер</h3><p>Личные и групповые чаты, передача карточек клиентов и общение внутри организации.</p></article>
<article><span class="feature-icon module-chat">05</span><small class="module-state">В ПЛАНЕ</small><h3>Обмен файлами</h3><p>Рабочие документы и вложения внутри локальной инфраструктуры компании.</p></article>
<article><span class="feature-icon module-task">06</span><small class="module-state">В ПЛАНЕ</small><h3>Задачи и поручения</h3><p>Назначение ответственных, сроки выполнения и контроль рабочих задач.</p></article>
</div></section>
<section class="privacy-section"><p class="eyebrow">ВАША ИНФРАСТРУКТУРА</p><h2 class="section-title">Ваш бизнес. Ваши данные.</h2><p>Звонки, клиентские базы и будущие чаты, файлы и задачи остаются внутри организации. Внешний сайт нужен для аккаунта и лицензирования, а не для хранения рабочих данных.</p><div class="privacy-points"><span>Локальный сервер</span><span>Без облачного реле</span><span>Телефоны без лицензионного лимита</span></div></section>
<section id="how" class="feature-section"><p class="eyebrow">02 / ПОДКЛЮЧЕНИЕ</p><h2 class="section-title">Три компонента. Единая среда.</h2><div class="grid steps"><article><small>ШАГ 01</small><h3>Call Bridge Server</h3><p>Установите локальный шлюз на компьютер компании и настройте лицензию.</p></article><article><small>ШАГ 02</small><h3>Call Bridge Android</h3><p>Подключите телефоны и разрешите приложению получать информацию о звонках.</p></article><article><small>ШАГ 03</small><h3>Call Bridge Widget</h3><p>Подключите рабочие места и настройте, какие звонки видит каждый менеджер.</p></article></div></section>
<section id="pricing" class="pricing-panel"><div><p class="eyebrow">03 / ПОДПИСКА</p><h2 class="section-title">Платите только<br>за рабочие места.</h2><p>Один аккаунт компании. Все реализованные функции и все будущие функциональные обновления входят в единую подписку.</p></div><article><p>✓ Телефоны отдельно не тарифицируются</p><p>✓ Локальный сервер включён</p><p>✓ Без платных функциональных модулей</p><small>Стоимость будет опубликована после пилотного тестирования.</small></article></section>
<section class="faq feature-section"><p class="eyebrow">04 / ВОПРОСЫ</p><h2 class="section-title">Частые вопросы</h2><details><summary>Нужно ли менять номер телефона?</summary><p>Нет, Call Bridge рассчитан на обычные входящие SIM-звонки Android.</p></details><details><summary>Передаётся ли запись разговора?</summary><p>Нет. Система не записывает и не передаёт аудио и не отвечает на звонки.</p></details><details><summary>Где хранится база клиентов?</summary><p>В вашей компании. Сайт управляет аккаунтом и лицензированием, а не содержимым клиентской базы.</p></details><details><summary>Можно ли уже скачать программу?</summary><p>Сейчас идёт пилотное тестирование. Публичные загрузки откроются после проверки пакетов.</p></details></section>
HTML
 );
}
if(in_array($path,['/login','/register'],true)){
 $register=$path==='/register';$title=$register?'Регистрация':'Вход';
 page($title,'<section class="auth"><h1>'.$title.'</h1>'.$notice.'<form method="post" action="'.h($path).'">'.csrf().'<label>Email<input name="email" type="email" autocomplete="email" required maxlength="254"></label><label>Пароль<input name="password" type="password" autocomplete="'.($register?'new-password':'current-password').'" required minlength="12" maxlength="72"></label><button class="btn">'.$title.'</button></form><p>'.($register?'<a href="/login">Уже есть аккаунт? Войти</a>':'<a href="/register">Создать аккаунт</a> · <a href="/forgot-password">Забыли пароль?</a>').'</p></section>');
}
if($path==='/account'){
 $id=requireAccount();
 try{$pdo=db();$verified=(bool)(new AuthSecurity($pdo))->state($id)['verified_at'];if($verified&&$method==='GET'){(new TrialService($pdo))->claim($id);}$q=$pdo->prepare('SELECT a.email,s.seat_limit,s.valid_until FROM accounts a LEFT JOIN subscriptions s ON s.account_id=a.id WHERE a.id=?');$q->execute([$id]);$s=$q->fetch(PDO::FETCH_ASSOC);if(!$s){$_SESSION=[];go('/login');}
 $q=$pdo->prepare('SELECT COUNT(*) FROM seat_leases l JOIN installations i ON i.id=l.installation_id WHERE i.account_id=? AND l.expires_at>?');$q->execute([$id,time()]);$used=(int)$q->fetchColumn();$limit=(int)$s['seat_limit'];$active=$limit>0&&(int)$s['valid_until']>time();
 $codeHtml=$code===null?'':'<div class="notice"><strong>Код активации действует 10 минут</strong><input readonly value="'.h($code).'"><p>Скопируйте код сейчас. Повторно он не показывается.</p></div>';
 page('Личный кабинет','<h1>Личный кабинет</h1><p><a href="/account/billing">Подписка и заказы</a></p><p>'.h($s['email']).'</p>'.(!$verified?'<p class="notice">Подтвердите email. <a href="/resend-verification">Отправить письмо повторно</a></p>':'').$notice.'<div class="grid"><article><small>Подписка</small><h2>'.($active?'Активна':'Не активна').'</h2></article><article><small>Лицензировано рабочих мест</small><h2>'.($active?$limit:0).'</h2></article><article><small>Действующих разрешений</small><h2>'.$used.'</h2></article></div><section><h2>Активация локальной программы</h2><p>Действует до: '.($active?h(gmdate('d.m.Y H:i',(int)$s['valid_until']).' UTC'):'—').'</p>'.$codeHtml.($active&&$verified?'<form method="post" action="/account/code">'.csrf().'<button class="btn">Получить код активации</button></form>':'<p>Для активации необходимы подтверждённый email и действующая подписка.</p>').'</section><form method="post" action="/logout">'.csrf().'<button>Выйти</button></form>');
 }catch(Throwable $e){http_response_code(503);page('Ошибка','<h1>Кабинет временно недоступен</h1>');}
}
http_response_code(404);page('Не найдено','<h1>Страница не найдена</h1>');
