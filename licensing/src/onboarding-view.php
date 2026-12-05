<?php
declare(strict_types=1);
require_once __DIR__.'/PilotPackages.php';

function pilotDownloadButton(string $kind): string {
 $label = match ($kind) {
  'windows' => 'Скачать установщик Windows (.exe)',
  'android' => 'Скачать приложение Android (.apk)',
  'widget' => 'Скачать виджет (.zip)',
 };
 return '<a class="btn" href="/account/start?package='.$kind.'">'.h($label).'</a>';
}

function onboardingSteps(): array {
 return [
  'server' => ['Установите Call Bridge Server', 'Скачайте и запустите файл .exe на компьютере, который будет работать шлюзом. Откройте Call Bridge из меню «Пуск». В меню значка Call Bridge рядом с часами выберите «Открыть локальную панель» и войдите в аккаунт, чтобы кабинет получил подтверждение установки.'],
  'login' => ['Войдите в аккаунт из программы', 'В локальной панели нажмите «Войти в аккаунт» и подтвердите подключение в открывшейся вкладке. Дождитесь сообщения о входе в Call Bridge Server.'],
  'workstation' => ['Создайте рабочее место', 'В локальной панели добавьте рабочее место. В мастере настройки сети включите защищённое подключение и настройте доверие к сертификату на компьютере с виджетом.'],
  'widget' => ['Установите и подключите виджет', 'Распакуйте ZIP в постоянную папку. Откройте расширения браузера, включите режим разработчика и загрузите распакованную папку. Скопируйте приглашение рабочего места из локальной панели в виджет и нажмите «Подключиться».'],
  'android' => ['Установите приложение Android', 'Скачайте файл .apk на телефон и откройте его для установки. Откройте приложение, настройте доверие к локальному сертификату и разрешите определение звонков. Затем подключите телефон по QR, чтобы подтвердить установку.'],
  'phone' => ['Подключите телефон по QR', 'В локальной панели добавьте телефон и откройте его QR-код. Отсканируйте его из приложения Call Bridge в локальной сети.'],
  'route' => ['Проверьте маршрут', 'В локальной панели сохраните маршрут от подключённого телефона до рабочего места с виджетом. Шлюз подтвердит маршрут, когда оба устройства выйдут на связь.'],
  'test' => ['Получите первый тестовый звонок', 'В локальной панели нажмите «Проверить маршрут и отправить звонок». Когда виджет сохранит карточку тестового звонка, настройка завершится автоматически.'],
 ];
}

function onboardingTime(int $time): string {
 if (!$time) return '';
 $date = (new DateTimeImmutable('@'.$time))->setTimezone(new DateTimeZone('Europe/Moscow'));
 return ' <time datetime="'.h($date->format(DateTimeInterface::ATOM)).'">'.h($date->format('d.m.Y H:i')).' МСК</time>';
}

function onboardingRecovery(): array {
 return [
  'widget' => ['Виджет давно не на связи', 'Откройте виджет на рабочем месте и нажмите «Повторить подключение». Если приглашение устарело или рабочее место пересоздано, скопируйте новое приглашение из локальной панели.'],
  'phone' => ['Телефон давно не на связи', 'Подключите телефон к локальной Wi-Fi сети, откройте Call Bridge и проверьте соединение. Если привязка потеряна, отсканируйте новый QR-код из локальной панели.'],
 ];
}

function onboardingView(array $status, bool $verified, bool $active): string {
 $steps = onboardingSteps();
 $next = $status['pending'];
 $title = $next === false ? 'Настройка завершена' : 'Первый запуск Call Bridge';
 $html = '<section class="onboarding" id="onboarding" aria-label="Первый запуск Call Bridge">';
 if ($next !== false) {
  $html .= '<h2>'.$title.'</h2>';
  if (!$verified) {
   $html .= '<p>Откройте ссылку из письма Call Bridge и введите код из этого письма.</p><p><a href="/resend-verification">Отправить письмо повторно</a></p>';
  } elseif (!$active) {
   $html .= '<p>Для начала настройки нужна действующая подписка.</p><p><a href="/account/billing">Проверить подписку</a></p>';
  } else {
   [$label, $hint] = $steps[$next];
   [$device, $instructions] = match ($next) {
    'server', 'login' => ['На компьютере со шлюзом', 'windows'],
    'workstation' => ['На компьютере со шлюзом', 'widget'],
    'widget' => ['На рабочем компьютере', 'widget'],
    'android' => ['На телефоне Android', 'android'],
    'phone' => ['На компьютере со шлюзом и телефоне Android', 'android'],
    'route', 'test' => ['На компьютере со шлюзом', 'first-call'],
   };
   $html .= '<h3>'.h($label).'</h3><p><strong>'.h($device).'</strong><br>'.h($hint).'</p>';
   $package = ['server'=>'windows', 'widget'=>'widget', 'android'=>'android'][$next] ?? null;
   if ($package) {
    $packages = new PilotPackages(getenv('CB_PILOT_PACKAGES_DIR')?:'');
    $html .= $packages->getApproved($package)
     ? '<p>'.pilotDownloadButton($package).'</p>'
     : '<p class="notice">Файл для скачивания пока недоступен.</p>';
   }
   $html .= '<p><a href="/account/start#'.h($instructions).'">Инструкция к этому шагу</a></p>';
  }
 }
 if ($active && $verified) {
  $recovery = onboardingRecovery();
  foreach ($status['offline'] as $kind) {
   $html .= '<div class="onboarding-offline"><strong>'.h($recovery[$kind][0]).'</strong>'
    .onboardingTime($status['steps'][$kind]).' <a class="btn" href="/account/start?recover='.$kind.'">Восстановить связь</a></div>';
  }
 }
 $html .= '<details><summary>'.($next === false ? $title : 'Все шаги настройки').'</summary><ol>';
 foreach ($steps as $kind => [$label]) {
  $time = $status['steps'][$kind];
  $state = in_array($kind, $status['offline'], true) ? 'Давно не на связи' : ($time ? 'Подтверждено' : 'Ожидает подтверждения');
  $html .= '<li>'.h($label).' <small>'.h($state).onboardingTime($time).'</small></li>';
 }
 return $html.'</ol></details></section>';
}
