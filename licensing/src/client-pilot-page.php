<?php
declare(strict_types=1);
require_once __DIR__.'/PilotPackages.php';
require_once __DIR__.'/PilotArtifacts.php';

$id=requireAccount();
if($_SERVER['REQUEST_METHOD']!=='GET'){header('Allow: GET');http_response_code(405);exit;}
$pdo=db();
if(!(new AuthSecurity($pdo))->state($id)['verified_at']){
 http_response_code(403);
 page('Подтвердите email','<h1>Подтвердите email</h1><p>Для начала откройте ссылку из письма Call Bridge.</p><p><a href="/resend-verification">Отправить письмо повторно</a></p>');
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
$customerPackage=static function(string $kind) use ($packages):?array {
 $release=PilotArtifacts::APPROVED[$kind]??null;
 $package=$packages->get($kind);
 return $release&&$package&&$package['commit']===$release['commit']&&$package['version']===$release['version']?$package:null;
};
$kind=$_GET['package']??null;
if($kind!==null){
 $package=is_string($kind)?$customerPackage($kind):null;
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
 'windows'=>['1. Установите Call Bridge Server','Запустите установщик, затем в локальной панели нажмите «Войти в аккаунт». Подтвердите подключение в открывшейся вкладке. Включите локальную сеть в мастере и выберите «Доверять на этом ПК».'],
 'widget'=>['2. Подключите рабочее место','Распакуйте ZIP в постоянную папку. Введите в адресной строке Яндекс Браузера <code>browser://extensions/</code>, Chrome <code>chrome://extensions/</code> или Edge <code>edge://extensions/</code>. Включите режим разработчика и загрузите папку. В локальной панели создайте приглашение, вставьте его в виджет и нажмите «Подключиться». Когда виджет в сети, можно нажать «Проверить только виджет» в локальной панели.'],
 'android'=>['3. Подключите телефон','На телефоне установите APK для пилота. Установите локальный сертификат, отсканируйте QR-код из локальной панели и разрешите приложению определять звонки. В панели сохраните маршрут на рабочее место и нажмите «Проверить маршрут и отправить звонок».'],
];
$html='<h1>Начало работы с Call Bridge</h1><p>Подписка активна. Пилотная версия для проверки звонков в вашей локальной сети.</p><div class="grid">';
foreach($steps as $key=>[$title,$instruction]){
 $package=$customerPackage($key);
 $html.='<article><h2>'.h($title).'</h2><p>'.$instruction.'</p>';
 $html.=$package?'<p><a class="btn" href="/account/start?package='.$key.'">Скачать '.h($package['filename']).'</a></p><p>Версия '.h($package['version']).'</p>':'<p class="notice">Пакет ещё не размещён.</p>';
 $html.='</article>';
}
page('Начало работы',$html.'</div><p><a href="/account">Личный кабинет</a></p>');
