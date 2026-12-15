<?php
declare(strict_types=1);

// Included only by the integration runner after it verifies the isolated test database.
if (!isset($db) || PHP_SAPI !== 'cli' || getenv('CB_INTEGRATION_TEST') !== '1') {
 throw new RuntimeException('Run through the isolated MySQL integration test');
}
require_once __DIR__.'/../src/PilotArtifacts.php';

function checkPilotDownloadsHttp(callable $request, string $directory): void {
 [, $account] = $request('/account');
 check(str_contains($account,'<a class="btn" href="/account/start">Загрузки и инструкции</a>'),
  'HTTP active customer account links to the catalog using the primary button style');

 $download = '/account/start?package=windows';
 [, $catalog] = $request('/account/start');
 [, $wizard] = $request('/account/onboarding');
 check(!str_contains($catalog,'href="'.$download.'"') && !str_contains($wizard,'href="'.$download.'"')
  && str_contains($wizard,'Файл для скачивания пока недоступен.') && $request($download)[0] === 404,
  'HTTP absent package has no link in the catalog or wizard and returns 404');
 check($request('/account/downloads')[0] === 403, 'HTTP regular client cannot open owner package import');

 // Windows packages have an archive digest and a separate digest for the extracted file.
 $payload = "test-only\0installer";
 $digest = hash('sha256',$payload);
 $installer = $directory.'/'.$digest.'-CallBridge-Setup.exe';
 $androidPayload = "test-only\0android";
 $androidDigest = hash('sha256',$androidPayload);
 $manifestPath = $directory.'/manifest.json';
 $manifest = [];
 foreach (['windows','widget'] as $kind) {
  $release = PilotArtifacts::APPROVED[$kind];
  $manifest[$kind] = [
   'version'=>$release['version'],'commit'=>$release['commit'],'sha256'=>$digest,'bytes'=>strlen($payload),
  ];
 }
 $release = PilotArtifacts::APPROVED['android'];
 $manifest['android'] = [
  'version'=>$release['version'],'commit'=>$release['commit'],'sha256'=>$androidDigest,'bytes'=>strlen($androidPayload),
 ];
 file_put_contents($installer,$payload);
 file_put_contents($directory.'/'.$androidDigest.'-CallBridge-Android.apk',$androidPayload);
 file_put_contents($directory.'/'.$digest.'-CallBridge-Widget.zip',$payload);
 file_put_contents($manifestPath,json_encode($manifest,JSON_THROW_ON_ERROR));
 check($request('/v1/widget-version')[0] === 404, 'HTTP widget catalog rejects an unapproved digest');

 [, $catalog] = $request('/account/start');
 [, $wizard] = $request('/account/onboarding');
 [$status,$body,,$headers] = $request($download);
 check(!preg_match('/Версия\s+\d+\.\d+\.\d+/u',$catalog),
  'HTTP customer catalog hides package version labels');
 $windowsLink = 'href="'.$download.'">Скачать установщик Windows (.exe)</a>';
 check(str_contains($catalog,$windowsLink) && str_contains($wizard,$windowsLink) && $status === 200 && $body === $payload
  && in_array('Content-Disposition: attachment; filename="CallBridge-Setup.exe"',$headers,true),
  'HTTP catalog and wizard link straight to the verified Windows EXE');

 $android = '/account/start?package=android';
 [$status,$body,,$headers] = $request($android);
 check(str_contains($catalog,'href="'.$android.'">Скачать приложение Android (.apk)</a>')
  && $status === 200 && $body === $androidPayload
  && in_array('Content-Disposition: attachment; filename="CallBridge-Android.apk"',$headers,true),
  'HTTP catalog links straight to the verified Android APK');

 file_put_contents($installer,str_repeat('x',strlen($payload)));
 check($request($download)[0] === 503, 'HTTP refuses a same-size installer with corrupted bytes');

 file_put_contents($installer,$payload);
 $manifest['windows']['commit'] = str_repeat('0',40);
 file_put_contents($manifestPath,json_encode($manifest,JSON_THROW_ON_ERROR));
 check($request($download)[0] === 404, 'HTTP refuses an installer from a different commit');
}

function importPilotArchivesHttp(PDO $db, callable $request, callable $csrf, string &$cookie, string $mfaKey, string $archives, string $directory): void {
 require_once __DIR__.'/../src/OwnerMfa.php';
 require_once __DIR__.'/../src/PilotPackages.php';
 $owner = account($db,true);
 $db->prepare('INSERT INTO owner_admins(account_id) VALUES(?)')->execute([$owner]);
 $secret = random_bytes(20);
 $nonce = random_bytes(SODIUM_CRYPTO_SECRETBOX_NONCEBYTES);
 $db->prepare('INSERT INTO owner_mfa(account_id,secret_cipher) VALUES(?,?)')
  ->execute([$owner,$nonce.sodium_crypto_secretbox($secret,$nonce,$mfaKey)]);
 $downloadPage = '/account/downloads';
 $customerCookie = $cookie;
 $cookie = '';
 try {
  [, $login] = $request('/login');
  [$status,,$location] = $request('/login',[
   'csrf'=>$csrf($login),'email'=>$owner.'@example.invalid','password'=>'synthetic-test-password',
  ]);
  check($status === 303 && $location === '/account', 'HTTP owner signs in with a separate session');
  [$status,,$location] = $request($downloadPage);
  check($status === 303 && $location === '/owner', 'HTTP import requires MFA even for the owner');
  [, $mfa] = $request('/owner');
  [$status,,$location] = $request('/owner',[
   'csrf'=>$csrf($mfa),'op'=>'owner_mfa','code'=>OwnerMfa::totp($secret,intdiv(time(),30)),
  ]);
  check($status === 303 && $location === '/owner', 'HTTP owner completes MFA before import');
  [$status,$catalog] = $request($downloadPage);
  check($status === 200 && !str_contains($catalog,'<button disabled>'), 'HTTP test owner can upload all original archives');
  $token = $csrf($catalog);
  foreach (['windows','android','widget'] as $kind) {
   [$status,,$location] = $request($downloadPage,['csrf'=>$token,'kind'=>$kind],archive:$archives.'/'.$kind.'.zip');
   check($status === 303 && $location === $downloadPage.'?imported=1', 'HTTP owner imports original '.$kind.' ZIP');
  }
 } finally {
  $cookie = $customerCookie;
 }
 $packages = new PilotPackages($directory);
 foreach (PilotPackages::TYPES as $kind=>[,, $filename]) {
  $approved = $packages->getApproved($kind);
  [$status,$body,,$headers] = $request('/account/start?package='.$kind);
  check($approved && $status === 200 && hash('sha256',$body) === $approved['sha256']
   && in_array('Content-Disposition: attachment; filename="'.$filename.'"',$headers,true),
   'HTTP customer downloads imported '.$filename);
 }
 [$status,$body] = $request('/v1/widget-version');
 check($status === 200 && json_decode($body,true,8,JSON_THROW_ON_ERROR) === ['version'=>PilotArtifacts::APPROVED['widget']['version']],
  'HTTP public widget catalog reports the imported version');
}

function checkClientOnboardingHttp(PDO $db): void {
 $portProbe = stream_socket_server('tcp://127.0.0.1:0');
 $listen = stream_socket_get_name($portProbe, false);
 fclose($portProbe);

 $directory = sys_get_temp_dir().'/cb-http-'.bin2hex(random_bytes(8));
 mkdir($directory, 0700);
 $public = realpath(__DIR__.'/../public');
 $router = $directory.'/router.php';
 $mail = $directory.'/mail';
 file_put_contents($router, '<?php $_SERVER["HTTPS"]="on"; if(is_file(__DIR__."/live-billing.json"))putenv("CB_BILLING_LIVE_ENABLED=1"); require '.var_export($public.'/index.php', true).';');
 file_put_contents($directory.'/offer.txt','Тестовая оферта Call Bridge');
 $server = null;
 $pipes = [];
 $mfaKey = random_bytes(SODIUM_CRYPTO_SECRETBOX_KEYBYTES);
 try {
  $server = proc_open([PHP_BINARY, '-d', 'session.save_path='.$directory, '-d',
   'sendmail_path=/bin/cat > '.escapeshellarg($mail), '-d', 'upload_max_filesize=32M',
   '-d', 'post_max_size=35M', '-S', $listen, $router],
   [0=>['file','/dev/null','r'],1=>['file',$directory.'/server.log','a'],2=>['file',$directory.'/server.log','a']],
   $pipes, $public, array_replace(getenv(), [
    'CB_OPEN_REGISTRATION'=>'1', 'CB_MAIL_ENABLED'=>'1', 'CB_MAIL_FROM'=>'pilot@example.invalid',
    'CB_PUBLIC_ORIGIN'=>'https://pilot.example.invalid', 'CB_DEVICE_ACTIVATION_ENABLED'=>'1',
    'CB_TRIAL_ENABLED'=>'1', 'CB_OWNER_ENABLED'=>'1', 'CB_PILOT_PACKAGES_DIR'=>$directory,
    'CB_MFA_KEY'=>base64_encode($mfaKey), 'CB_SITE_DOCUMENTS_DIR'=>$directory,
    'CB_YOOKASSA_LIVE_CONFIG'=>$directory.'/live-billing.json',
   ]));
  if (!is_resource($server)) throw new RuntimeException('Could not launch the loopback test site');
  $ready = false;
  for ($attempt=0; $attempt<100; $attempt++) {
   $connection = @stream_socket_client('tcp://'.$listen, $errno, $error, 0.1);
   if ($connection) {fclose($connection); $ready=true; break;}
   usleep(20000);
  }
  if (!$ready) throw new RuntimeException('Loopback test site did not start');

  $cookie = '';
  $request = static function(string $path, ?array $form=null, ?array $json=null, string $bearer='', ?string $archive=null) use ($listen, &$cookie): array {
   $headers = ['Connection: close'];
   $body = '';
   if ($cookie && $json === null) $headers[] = 'Cookie: '.$cookie;
   if ($bearer) $headers[] = 'Authorization: Bearer '.$bearer;
   if ($archive !== null) {
    $boundary = bin2hex(random_bytes(16));
    $headers[] = 'Content-Type: multipart/form-data; boundary='.$boundary;
    foreach ($form as $name=>$value) {
     $body .= "--$boundary\r\nContent-Disposition: form-data; name=\"$name\"\r\n\r\n$value\r\n";
    }
    $bytes = file_get_contents($archive);
    if ($bytes === false) throw new RuntimeException('Cannot open original pilot archive');
    $body .= "--$boundary\r\nContent-Disposition: form-data; name=\"archive\"; filename=\"original.zip\"\r\n"
     ."Content-Type: application/zip\r\n\r\n".$bytes."\r\n--$boundary--\r\n";
   } elseif ($form !== null) {
    $headers[] = 'Content-Type: application/x-www-form-urlencoded';
    $body = http_build_query($form);
   }
   if ($json !== null) {
    $headers[] = 'Content-Type: application/json';
    $body = json_encode($json, JSON_THROW_ON_ERROR);
   }
   $context = stream_context_create(['http'=>[
    'method'=>$form === null && $json === null ? 'GET' : 'POST',
    'header'=>implode("\r\n",$headers), 'content'=>$body, 'ignore_errors'=>true,
    'follow_location'=>0, 'timeout'=>$archive === null ? 5 : 30,
   ]]);
   $response = file_get_contents('http://'.$listen.$path, false, $context);
   if ($response === false) throw new RuntimeException('HTTP request failed: '.$path);
   $status = (int)explode(' ', $http_response_header[0], 3)[1];
   $location = '';
   foreach ($http_response_header as $header) {
    if (preg_match('/^Set-Cookie: (PHPSESSID=[^;]+)/i', $header, $match)) $cookie = $match[1];
    if (stripos($header, 'Location: ')===0) $location = substr($header, 10);
   }
   return [$status, $response, $location, $http_response_header];
  };
  $csrf = static function (string $html): string {
   if (!preg_match('/name="csrf" value="([a-f0-9]{64})"/', $html, $match)) throw new RuntimeException('Missing CSRF input');
   return $match[1];
  };
  $next = static function(string $step) use ($request): bool {
   [$status,$html] = $request('/account/onboarding');
   return $status === 200 && str_contains($html, '<h3>'.$step.'</h3>');
  };

  [$status,,$location] = $request('/account/start?package=windows');
  check($status === 303 && $location === '/login', 'HTTP guest must sign in to download an installer');
  [, $registration] = $request('/register');
  $clientEmail = bin2hex(random_bytes(8)).'@example.invalid';
  check(str_contains($registration,'minlength="6"')&&str_contains($registration,'data-password-toggle'),'HTTP registration shows a six-character minimum and a password visibility control');
  [$status,,$location] = $request('/register', [
   'csrf'=>$csrf($registration), 'email'=>$clientEmail, 'password'=>'тестAa',
  ]);
  check($status === 303 && $location === '/account', 'HTTP new client registers');
  check($request('/account/start?package=windows')[0] === 403, 'HTTP new client must verify email before downloading');
  $message = is_file($mail) ? file_get_contents($mail) : '';
  check(preg_match('/Код: ([a-f0-9]{64})/u', $message, $code) === 1,'HTTP captures verification email locally');
  check(str_contains($message,'https://pilot.example.invalid/verify-email#verify='.$code[1])&&str_contains($message,'Чтобы подтвердить адрес электронной почты'),'HTTP verification email is in Russian and contains a link and the same manual code');
  [, $verification] = $request('/verify-email');
  check(str_contains($verification,'Запросить новый код'), 'HTTP verification offers a new code');
  [$invalidStatus,$invalid] = $request('/verify-email', ['csrf'=>$csrf($verification), 'code'=>'invalid']);
  check($invalidStatus === 200 && str_contains($invalid,'Код недействителен или истёк') && !str_contains($invalid,'пароль не соответствует'),
   'HTTP verification error refers only to the code');
  [, $resend] = $request('/resend-verification');
  check(str_contains($resend,'Ввести код из письма'), 'HTTP resend links back to verification');
  check($request('/resend-verification', ['csrf'=>$csrf($resend), 'email'=>$clientEmail])[0] === 200, 'HTTP new code requested');
  check(preg_match('/Код: ([a-f0-9]{64})/u', file_get_contents($mail), $latest) === 1 && $code[1] !== $latest[1],
   'HTTP resend issues a new verification code');
  check($request('/verify-email', ['csrf'=>$csrf($verification), 'code'=>$code[1]])[0] === 200, 'HTTP previous code is rejected');
  check($request('/account/start?package=windows')[0] === 403, 'HTTP invalid code leaves the account unverified');
  $pasted = "  CODE: ".strtoupper(substr($latest[1],0,32))."\r\n ".substr($latest[1],32)."  ";
  check($request('/verify-email', ['csrf'=>$csrf($verification), 'code'=>$pasted])[0] === 303,
   'HTTP verification accepts a pasted label, capitals, and wrapped code');
  check($request('/verify-email', ['csrf'=>$csrf($verification), 'code'=>$latest[1]])[0] === 200, 'HTTP verification code cannot be reused');
  check($next('Установите Call Bridge Server'), 'HTTP verified client receives trial and starts onboarding');
  $billingPath = '/account/billing';
  $reviewAt = static function(array $form) use ($request,$billingPath):array{
   [$status,,$location]=$request($billingPath,$form);
   check($status===303&&preg_match('~^/account/billing\?review=[a-f0-9-]{36}$~D',$location)===1,'HTTP preview redirects to a reusable GET page');
   $response=$request($location);
   return [$response[0],$response[1],$location];
  };
  $q=$db->prepare('SELECT id FROM accounts WHERE email=?');
  $q->execute([$clientEmail]);
  $clientId=$q->fetchColumn();
  $db->prepare('UPDATE accounts SET monthly_price_override_kopecks=1000 WHERE id=?')->execute([$clientId]);
  [, $home] = $request('/');
  [, $personalBilling] = $request($billingPath);
  [, $customerAccount] = $request('/account');
  check(str_contains($customerAccount,'class="aux-btn" href="/account/billing">Подписка и заказы')
   && str_contains($personalBilling,'class="aux-btn" href="/account">Вернуться в кабинет'),
   'HTTP billing and account navigation use visible action buttons');
  check(str_contains($home,'299 ₽ за рабочее место в месяц')&&str_contains($personalBilling,'10,00 ₽ за 30 дней'),
   'HTTP homepage shows the base price while the customer sees their own price');
  check(str_contains($personalBilling,'Текущий пробный доступ')&&str_contains($personalBilling,'Следующий платный период')&&!str_contains($personalBilling,'Рассчитать доплату'),'HTTP trial and paid periods are separate');
  [, $personalReview] = $reviewAt([
   'csrf'=>$csrf($personalBilling),'billing_action'=>'review','seats'=>1,'periods'=>1,
  ]);
  check(str_contains($personalReview,'10,00 ₽'),'HTTP review calculates the customer price');
  $db->prepare('UPDATE accounts SET monthly_price_override_kopecks=NULL WHERE id=?')->execute([$clientId]);
  [, $billingPage] = $request($billingPath);
  $reviewForm = ['csrf'=>$csrf($billingPage),'billing_action'=>'review','seats'=>2,'periods'=>1];
  [$status,$firstReview] = $reviewAt($reviewForm);
  check($status === 200 && str_contains($firstReview,'598,00 ₽') && !str_contains($firstReview,'Ожидает подтверждения'),
   'HTTP billing shows the total before creating an order');
  check(preg_match('/name="order_id" value="([^"]+)"/',$firstReview,$firstOrder) === 1,'HTTP first quote has a confirmation ID');
  [, $secondReview] = $reviewAt(array_replace($reviewForm,['periods'=>2]));
  check(str_contains($secondReview,'1 196,00 ₽') && preg_match('/name="order_id" value="([^"]+)"/',$secondReview,$secondOrder) === 1,
   'HTTP different billing choice updates the total');
  $createForm = ['csrf'=>$csrf($secondReview),'billing_action'=>'create','order_id'=>$firstOrder[1]];
  [, $oldReview] = $request($billingPath,$createForm);
  check(str_contains($oldReview,'Расчёт недоступен') && !str_contains($oldReview,'Ожидает подтверждения'),
   'HTTP stale tab cannot confirm a different reviewed order');
  $createForm['order_id'] = $secondOrder[1];
  [$status,,$location] = $request($billingPath,$createForm);
  check($status === 303 && $location === $billingPath,'HTTP submits the reviewed order');
  [, $duplicate] = $request($billingPath,$createForm);
  check(substr_count($duplicate,'Ожидает подтверждения') === 1 && str_contains($duplicate,'1 196,00 ₽'),
   'HTTP repeated confirmation leaves one order at the reviewed price');
  $liveConfig=$directory.'/live-billing.json';
  file_put_contents($liveConfig,json_encode(['shop_id'=>'123456','secret_key'=>'live_synthetic_fixture',
   'vat_code'=>7,'payment_subject'=>'intellectual_activity','payment_mode'=>'full_payment'],JSON_THROW_ON_ERROR));
  chmod($liveConfig,0600);
  $db->prepare('UPDATE accounts SET monthly_price_override_kopecks=1000 WHERE id=?')->execute([$clientId]);
  [, $liveReview,$liveReviewUrl] = $reviewAt(array_replace($reviewForm,['seats'=>1]));
  check(str_contains($liveReview,'href="/offer" target="_blank" rel="noopener noreferrer"')&&str_contains($liveReview,'10,00 ₽'),
   'HTTP live offer opens in another tab without replacing the 10-ruble review');
  check($request('/offer')[0]===200&&str_contains($request($liveReviewUrl)[1],'10,00 ₽')
   &&str_contains($request($billingPath)[1],'Перейти к оплате'),'HTTP the review survives reading the offer and returning to billing');
  check(str_contains($request($billingPath.'?edit=1')[1],'Рассчитать стоимость'),'HTTP customer can explicitly edit review parameters');
  putenv('CB_BILLING_LIVE_ENABLED=1');
  $billing=new BillingService($db);
  $existing=$billing->create($clientId,id(),1,1,$billing->preview($clientId,1,1,'live'),'live');
  putenv('CB_BILLING_LIVE_ENABLED=0');
  [, $pendingBilling] = $request($billingPath);
  check(str_contains($pendingBilling,'Продолжить оплату')&&str_contains($pendingBilling,'10,00 ₽')
   &&str_contains($pendingBilling,'value="'.$existing['id'].'"')&&!str_contains($pendingBilling,'Рассчитать стоимость'),
   'HTTP pending live order is prominently resumable without a second order');
  unlink($liveConfig);
  $db->prepare('UPDATE accounts SET monthly_price_override_kopecks=NULL WHERE id=?')->execute([$clientId]);
  [$status] = $request('/owner');
  check($status === 403, 'HTTP client has no owner access');
  checkPilotDownloadsHttp($request,$directory);
  $archives = getenv('CB_TEST_APPROVED_ARCHIVES_DIR');
  if ($archives) importPilotArchivesHttp($db,$request,$csrf,$cookie,$mfaKey,$archives,$directory);
  check($next('Установите Call Bridge Server'), 'HTTP downloading the installer does not advance onboarding');

  $verifier = bin2hex(random_bytes(32));
  [$status, $json] = $request('/v1/device/start', null, ['challenge'=>hash('sha256', $verifier)]);
  check($status === 200, 'HTTP gateway starts account sign-in');
  $device = json_decode($json, true, 8, JSON_THROW_ON_ERROR)['id'];
  $poll = ['id'=>$device, 'verifier'=>$verifier];
  check($request('/v1/device/poll', null, $poll)[0] === 202, 'HTTP sign-in waits for browser approval');
  $otherEmail = account($db,true).'@example.invalid';
  [, $otherLogin] = $request('/login');
  check($request('/login',['csrf'=>$csrf($otherLogin),'email'=>$otherEmail,'password'=>'synthetic-test-password'])[0] === 303,
   'HTTP browser has a different account signed in before device approval');
  [, $approval] = $request('/device?id='.$device);
  check(str_contains($approval,$otherEmail) && str_contains($approval,'Войти в другой аккаунт'),
   'HTTP device approval shows the signed-in account and offers an account switch');
  $switch = ['id'=>$device,'op'=>'switch-account','csrf'=>$csrf($approval)];
  check($request('/device',array_replace($switch,['csrf'=>'invalid']))[0] === 403,
   'HTTP device account switch requires a valid CSRF token');
  [$status,,$location] = $request('/device',$switch);
  check($status === 303 && $location === '/login' && $request('/v1/device/poll',null,$poll)[0] === 202,
   'HTTP account switch keeps the device request pending and returns to login');
  [, $login] = $request('/login');
  [$status,,$location] = $request('/login',[
   'csrf'=>$csrf($login),'email'=>$clientEmail,'password'=>'тестAa',
  ]);
  check($status === 303 && $location === '/device?id='.$device,
   'HTTP sign-in to the intended account returns to the same device request');
  [, $approval] = $request($location);
  check(str_contains($approval,$clientEmail) && !str_contains($approval,$otherEmail),
   'HTTP approval shows the intended account after switching');
  [, $confirmed] = $request('/device', ['id'=>$device, 'csrf'=>$csrf($approval)]);
  check(str_contains($confirmed,'Подключение подтверждено'), 'HTTP client approves its installation');
  [$status,$json] = $request('/v1/device/poll', null, $poll);
  check($status === 200, 'HTTP gateway receives installation credentials');
  $credentials = json_decode($json, true, 8, JSON_THROW_ON_ERROR);
  $token = $credentials['token'];
  $installationAccount = '/v1/installation/account';
  [$status,$identity] = $request($installationAccount,null,null,$token);
  check($status === 200 && json_decode($identity,true,8,JSON_THROW_ON_ERROR) === ['email'=>$clientEmail],
   'HTTP installation receives only its own account email');
  check($request($installationAccount)[0] === 401 &&
   $request($installationAccount,null,null,str_repeat('0',64))[0] === 403,
   'HTTP installation email requires a valid installation token even in a signed-in browser');
  check($request($installationAccount,null,[],$token)[0] === 405,
   'HTTP installation email supports only GET');
  check($next('Установите Call Bridge Server'), 'HTTP approval alone leaves installation pending');

  $times = array_fill_keys(Onboarding::FIELDS,0);
  $expected = [
   ['next'=>'Создайте рабочее место'],
   ['workstation'=>time(),'next'=>'Установите и подключите виджет'],
   ['widget'=>time(),'next'=>'Установите приложение Android'],
   ['phone'=>time(),'next'=>'Проверьте маршрут'],
   ['route'=>time(),'next'=>'Получите первый тестовый звонок'],
  ];
  foreach ($expected as $step) {
   $label = $step['next'];
   unset($step['next']);
   $times = array_replace($times,$step);
   check($request('/v1/onboarding', null, $times,$token)[0] === 200 && $next($label), 'HTTP onboarding advances to '.$label);
  }
  $times['test'] = time();
  check($request('/v1/onboarding', null, $times,$token)[0] === 200, 'HTTP accepts the technical test timestamp');
  [$status,$wizard] = $request('/account/onboarding');
  check($status === 200 && str_contains($wizard, '<details><summary>Настройка завершена</summary>')
   && !str_contains($wizard, '<h3>'), 'HTTP completion collapses to a summary');

  // Age only this synthetic installation instead of waiting for the offline threshold.
  $age = $db->prepare('UPDATE installation_onboarding SET gateway=?,phone=?,widget=? WHERE installation_id=?');
  $now = time();
  $overdue = $now - 25*3600;
  $setPresence = static function(int $gateway,int $phone,int $widget) use ($age,$credentials): void {
   $age->execute([$gateway,$phone,$widget,$credentials['installation']]);
   check($age->rowCount() === 1,'HTTP test aged its own installation');
  };
  $checkWarnings = static function(array $expected, string $test) use ($request): void {
   [$status,$wizard] = $request('/account/onboarding');
   $warningPattern = '~<div class="onboarding-offline"><strong>([^<]+)</strong> <time datetime="[^"]+">[^<]+</time>'
    .' <a class="btn" href="/account/start\?recover=(phone|widget)">Восстановить связь</a></div>~u';
   preg_match_all($warningPattern, $wizard, $warnings, PREG_SET_ORDER);
   $actual = array_column($warnings,1,2);
   check($status === 200 && str_contains($wizard, '<details><summary>Настройка завершена</summary>')
    && substr_count($wizard,'class="onboarding-offline"') === count($expected) && $actual === $expected, $test);
  };

  $setPresence($now,$now-5*60,$now);
  $checkWarnings([], 'HTTP brief phone disconnect keeps setup complete without a warning');
  $setPresence($now,$overdue,$now);
  $checkWarnings(['phone'=>'Телефон давно не на связи'], 'HTTP only the overdue phone shows a recovery link');
  [$status,$recovery] = $request('/account/start?recover=phone');
  check($status === 200 && str_contains($recovery,'Подключите телефон к локальной Wi-Fi сети'), 'HTTP phone recovery opens phone instructions');

  $setPresence($now,$now,$overdue);
  $checkWarnings(['widget'=>'Виджет давно не на связи'], 'HTTP only the overdue widget shows a recovery link');
  [$status,$recovery] = $request('/account/start?recover=widget');
  check($status === 200 && str_contains($recovery,'Повторить подключение'), 'HTTP widget recovery opens widget instructions');

  $setPresence($now-30*60,$overdue,$overdue);
  $checkWarnings([], 'HTTP stale gateway suppresses device warnings');
  $recovered = array_fill_keys(Onboarding::FIELDS,0);
  $recovered['phone'] = time();
  check($request('/v1/onboarding', null, $recovered,$token)[0] === 200, 'HTTP recovered phone reports a fresh timestamp without repeating test');
  $checkWarnings(['widget'=>'Виджет давно не на связи'], 'HTTP recovering phone leaves the widget warning in place');
  $recovered['widget'] = time();
  check($request('/v1/onboarding', null, $recovered,$token)[0] === 200, 'HTTP recovered widget reports a fresh timestamp without repeating test');
  $checkWarnings([], 'HTTP recovery clears warnings while preserving completed setup');
 } finally {
  if (is_resource($server)) {proc_terminate($server); proc_close($server);}
  foreach (new FilesystemIterator($directory) as $file) unlink($file->getPathname());
  rmdir($directory);
 }
}

checkClientOnboardingHttp($db);
