<?php
declare(strict_types=1);
require_once __DIR__.'/PilotPackages.php';

$id=requireAccount();
if($_SERVER['REQUEST_METHOD']!=='GET'){header('Allow: GET');http_response_code(405);exit;}
$pdo=db();
if(!(new AuthSecurity($pdo))->state($id)['verified_at']){
 http_response_code(403);
 page('Подтвердите email','<h1>Подтвердите email</h1><p>Откройте ссылку из письма Call Bridge и введите код из этого письма.</p><p><a href="/resend-verification">Отправить письмо повторно</a></p>');
}
(new TrialService($pdo))->claim($id);
$q=$pdo->prepare('SELECT seat_limit,valid_until FROM subscriptions WHERE account_id=?');
$q->execute([$id]);
$subscription=$q->fetch(PDO::FETCH_ASSOC);
if(!$subscription||(int)$subscription['seat_limit']<1||(int)$subscription['valid_until']<=time()){
 http_response_code(403);
 page('Подписка Call Bridge','<h1>Требуется действующая подписка</h1><p>Проверьте статус подписки в личном кабинете.</p><a href="/account">Личный кабинет</a>');
}

$packages=new PilotPackages(getenv('CB_PILOT_PACKAGES_DIR')?:'');
$kind=$_GET['package']??null;
if($kind!==null){
 $package=is_string($kind)?$packages->getApproved($kind):null;
 if(!$package){http_response_code(404);page('Загрузка недоступна','<h1>Пакет пока недоступен</h1><p><a href="/account/start">Вернуться к началу работы</a></p>');}
 $file=$packages->openVerified($package);
 if(!$file){http_response_code(503);page('Загрузка недоступна','<h1>Пакет временно недоступен</h1><p><a href="/account/start">Вернуться к началу работы</a></p>');}
 session_write_close();
 header('Content-Type: application/octet-stream');
 header('Content-Disposition: attachment; filename="'.$package['filename'].'"');
 header('Content-Length: '.$package['bytes']);
 header('Cache-Control: private, no-store');
 fpassthru($file);
 fclose($file);
 exit;
}

$recover=$_GET['recover']??null;
$recovery=onboardingRecovery();
if(is_string($recover)&&isset($recovery[$recover])){
 [$title,$instructions]=$recovery[$recover];
 page('Восстановление связи','<h1>'.h($title).'</h1><p>'.h($instructions).'</p><p><a href="/account">Вернуться в личный кабинет</a></p>');
}

$steps=[
 'windows'=>['1. Установите Call Bridge Server','Откройте скачанный файл .exe. После установки откройте Call Bridge из меню «Пуск». В области уведомлений рядом с часами откройте меню значка Call Bridge и выберите «Открыть локальную панель». В панели нажмите «Войти в аккаунт». Во вкладке подтверждения проверьте email. Если указан другой адрес, нажмите «Войти в другой аккаунт», затем подтвердите подключение. Включите локальную сеть в мастере и выберите «Доверять на этом ПК».'],
 'widget'=>['2. Подключите рабочее место','В локальной панели создайте приглашение, вставьте его в установленный виджет и нажмите «Подключиться».'],
 'android'=>['3. Подключите телефон','Скачайте файл .apk на телефон и откройте его для установки. Установите локальный сертификат, отсканируйте QR-код из локальной панели и разрешите приложению определять звонки. В панели сохраните маршрут на рабочее место и нажмите «Проверить маршрут и отправить звонок».'],
];
$storeLinks=[];
$operaUrl=operaAddonUrl();
if($operaUrl!==null){
 $storeLinks['widget']=[$operaUrl,'Установить в Яндекс Браузер'];
}
if(getenv('CB_RUSTORE_ENABLED')==='1'){
 $storeLinks['android']=['https://www.rustore.ru/catalog/app/ru.callbridge.app','Установить из RuStore'];
 $steps['android'][1]='Установите приложение из RuStore. Установите локальный сертификат, отсканируйте QR-код из локальной панели и разрешите приложению определять звонки. В панели сохраните и проверьте маршрут.';
}

$html='<h1>Начало работы с Call Bridge</h1><p>Подписка активна. Установите три компонента и проверьте маршрут звонка в вашей локальной сети.</p><div class="grid">';
foreach($steps as $key=>[$title,$instruction]){
 $package=$packages->getApproved($key);
 $html.='<article id="'.h($key).'"><h2>'.h($title).'</h2><p>'.$instruction.'</p>';
 if(isset($storeLinks[$key])){
  [$url,$label]=$storeLinks[$key];
  $html.='<p><a class="btn" href="'.h($url).'">'.h($label).'</a></p>';
 }
 if($package){
  if($key==='widget'){
   $html.='<p>'.pilotDownloadButton($key,'Скачать ZIP с рубота.рф').'</p><details>'
    .'<summary>Установить из ZIP</summary><p>Распакуйте архив в постоянную папку. Для Chrome откройте <code>chrome://extensions/</code>, для Edge — <code>edge://extensions/</code>, для Яндекс Браузера — <code>browser://extensions/</code>. Включите режим разработчика, нажмите «Загрузить распакованное расширение» и выберите папку виджета.</p>'
    .'<p>Для обновления скачайте новый ZIP, замените файлы в той же папке и нажмите «Обновить» на странице расширений.</p></details>';
  }else{
   $html.='<p>'.pilotDownloadButton($key).'</p>';
  }
 }
 elseif(!isset($storeLinks[$key]))$html.='<p class="notice">Пакет ещё не размещён.</p>';
 $html.='</article>';
}
$html.=<<<'HTML'
</div>
<section aria-labelledby="pilot-more">
<h2 id="pilot-more">После тестового звонка</h2>
<details><summary>Управление SIM-звонком с компьютера</summary><p>В Call Bridge на телефоне нажмите «Управлять звонками с компьютера» и выберите Call Bridge приложением «Телефон» в Android. Выполните запросы разрешений на экране. Кнопки появятся у рабочих мест, которым направлены звонки телефона. Звук остаётся на телефоне.</p></details>
<details><summary>Уведомления MAX и VK</summary><p>В Call Bridge на Android откройте «Настройки телефона» → «Уведомления MAX и VK» и разрешите доступ к системным уведомлениям. Уведомления MAX, ВКонтакте или VK Мессенджера должны быть включены на телефоне.</p></details>
<details><summary>Чаты, файлы и поручения</summary><p>В виджете откройте «Сообщения коллегам» для чатов и файлов или «Поручения» для задач с напоминаниями, повторами и чек-листами. В карточке звонка доступны итог разговора и быстрый перезвон.</p></details>
</section>
HTML;
page('Начало работы',$html.'<p><a href="/account">Личный кабинет</a></p>');
