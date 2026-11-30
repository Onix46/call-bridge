<?php
declare(strict_types=1);
require_once __DIR__.'/PilotPackages.php';
$id=requireAccount();
$pdo=db();
require_once __DIR__.'/OwnerAdmin.php';
if(getenv('CB_OWNER_ENABLED')!=='1'||!(new OwnerAdmin($pdo))->allowed($id)||!(new AuthSecurity($pdo))->state($id)['verified_at']){http_response_code(403);page('Доступ ограничен','<h1>Пилотные загрузки закрыты</h1>');}
if((int)($_SESSION['owner_mfa_until']??0)<=time())go('/owner');
if($_SERVER['REQUEST_METHOD']!=='GET'){http_response_code(405);exit;}
$packages=new PilotPackages(getenv('CB_PILOT_PACKAGES_DIR')?:'');
$kind=$_GET['package']??null;
if($kind!==null){
 $r=is_string($kind)?$packages->get($kind):null;
 if(!$r){http_response_code(404);page('Недоступно','<h1>Пакет пока недоступен</h1>');}
 $f=fopen($r['path'],'rb');
 if(!$f){http_response_code(503);exit;}
 $stat=fstat($f);$ctx=hash_init('sha256');$count=hash_update_stream($ctx,$f);$hash=hash_final($ctx);
 if($stat['size']!==$r['bytes']||$count!==$r['bytes']||!hash_equals($r['sha256'],$hash)||!rewind($f)){fclose($f);http_response_code(503);exit('Package verification failed');}
 session_write_close();
 header('Content-Type: application/octet-stream');header('Content-Disposition: attachment; filename="'.$r['filename'].'"');header('Content-Length: '.$r['bytes']);header('Cache-Control: private, no-store');fpassthru($f);fclose($f);exit;
}
$html='<h1>Пилотные загрузки</h1><p>Только для владельца. Тестовые сборки, не коммерческий релиз.</p><div class="grid">';
foreach(PilotPackages::TYPES as $k=>[$title,$platform,$filename]){
 $r=$packages->get($k);
 $html.='<article><h3>'.h($title).'</h3><p>'.h($platform).'</p>';
 if($r)$html.='<p>Версия '.h($r['version']).' · '.h(number_format($r['bytes']/1048576,1,',',' ')).' МБ</p><p class="notice">SHA-256: '.h($r['sha256']).'</p><p><a class="btn" href="/account/downloads?package='.h($k).'">Скачать</a></p>';
 else $html.='<p class="muted">Проверенный пакет ещё не размещён.</p>';
 $html.='</article>';
}
page('Пилотные загрузки',$html.'</div><p><a href="/owner">Управление сервисом</a></p>');
