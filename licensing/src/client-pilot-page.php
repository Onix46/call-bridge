<?php
declare(strict_types=1);
require_once __DIR__.'/SubscriptionAccess.php';
require_once __DIR__.'/PilotPackages.php';

$id=requireAccount();
if($_SERVER['REQUEST_METHOD']!=='GET'){header('Allow: GET');http_response_code(405);exit;}
$pdo=db();
if(!(new AuthSecurity($pdo))->state($id)['verified_at']){
 http_response_code(403);
 page('Подтвердите email','<h1>Подтвердите email</h1><p>Откройте ссылку из письма Call Bridge и введите код из этого письма.</p><p><a href="/resend-verification">Отправить письмо повторно</a></p>');
}
(new TrialService($pdo))->claim($id);
$q=$pdo->prepare('SELECT seat_limit,valid_until FROM '.SubscriptionAccess::relation().' s WHERE account_id=?');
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
 header('Content-Type: '.($kind==='android'?'application/vnd.android.package-archive':'application/octet-stream'));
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
 'windows'=>['1. Установите Call Bridge Server', <<<'HTML'
<ol>
 <li>Откройте скачанный EXE и пройдите установку.</li>
 <li>В меню «Пуск» откройте Call Bridge. Рядом с часами нажмите значок программы и выберите «Открыть локальную панель».</li>
 <li>Нажмите «Войти в аккаунт» и подтвердите подключение в открывшейся вкладке.</li>
 <li>В окне настройки сети нажмите «Подключить устройства» и подтвердите запросы Windows. Call Bridge сам перезапустит шлюз.</li>
</ol>
HTML
 ],
 'widget'=>['2. Установите виджет', <<<'HTML'
<ol>
 <li>Распакуйте ZIP в постоянную папку на рабочем месте.</li>
 <li>Скопируйте адрес для вашего браузера в адресную строку и нажмите Enter:
  <ul>
   <li>Яндекс Браузер <code>browser://extensions/</code> · <a href="https://yandex.ru/support/browser/ru/personalization/extension" target="_blank" rel="noopener">Справка</a></li>
   <li>Chrome <code>chrome://extensions/</code> · <a href="https://developer.chrome.com/docs/extensions/get-started/tutorial/hello-world#load-unpacked" target="_blank" rel="noopener">Справка</a></li>
   <li>Edge <code>edge://extensions/</code> · <a href="https://learn.microsoft.com/en-us/microsoft-edge/extensions/getting-started/extension-sideloading" target="_blank" rel="noopener">Справка</a></li>
  </ul>
 </li>
 <li>Включите «Режим разработчика». Нажмите «Загрузить распакованное расширение» и выберите папку, в которой лежит <code>manifest.json</code>.</li>
 <li>В локальной панели создайте приглашение рабочего места. Откройте виджет из меню расширений, вставьте приглашение и нажмите «Подключиться».</li>
</ol>
<details>
 <summary>Как обновить виджет</summary>
 <p>Скачайте новый ZIP и замените файлы в той же папке. Откройте страницу расширений и нажмите значок обновления на карточке Call Bridge.</p>
</details>
HTML
 ],
 'android'=>['3. Подключите телефон', <<<'HTML'
<ol>
 <li>Для установки требуется Android 9 или новее. Откройте эту страницу на телефоне и дождитесь завершения загрузки APK. Откройте файл CallBridge-Android.apk из загрузок. Если Android запросит разрешение на установку из этого источника, откройте «Настройки», разрешите установку и вернитесь к APK.</li>
 <li>Откройте Call Bridge, отсканируйте QR-код из локальной панели и подтвердите подключение к вашему шлюзу.</li>
 <li>На Android 9 разрешите доступ к телефону и журналу вызовов. На Android 10 и новее выберите Call Bridge для определения звонков. В локальной панели сохраните маршрут и нажмите «Проверить маршрут и отправить звонок».</li>
</ol>
HTML
 ],
];

$html='<h1>Загрузки и инструкции</h1><p><a href="#windows">Windows</a> · <a href="#widget">Виджет</a> · <a href="#android">Android</a></p><div class="grid">';
foreach($steps as $key=>[$title,$instruction]){
 $package=$packages->getApproved($key);
 $html.='<article id="'.h($key).'"><h2>'.h($title).'</h2>';
 $html.=$package?'<p>'.pilotDownloadButton($key).'</p>':'<p class="notice">Пакет ещё не размещён.</p>';
 $html.=$instruction.'</article>';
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
