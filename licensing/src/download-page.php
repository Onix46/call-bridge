<?php
declare(strict_types=1);
require_once __DIR__.'/PilotPackages.php';
$id=requireAccount();
$pdo=db();
require_once __DIR__.'/OwnerAdmin.php';
if(getenv('CB_OWNER_ENABLED')!=='1'||!(new OwnerAdmin($pdo))->allowed($id)||!(new AuthSecurity($pdo))->state($id)['verified_at']){http_response_code(403);page('Доступ ограничен','<h1>Пилотные загрузки закрыты</h1>');}
if((int)($_SESSION['owner_mfa_until']??0)<=time())go('/owner');
require_once __DIR__.'/PilotImport.php';
require_once __DIR__.'/PilotReadiness.php';
$ready=PilotReadiness::check(getenv('CB_PILOT_PACKAGES_DIR')?:'');
$message='';
if($_SERVER['REQUEST_METHOD']==='POST'){
 if(empty($_POST)&&empty($_FILES)&&(int)($_SERVER['CONTENT_LENGTH']??0)>0){http_response_code(413);page('Архив слишком большой','<h1>Превышен лимит загрузки хостинга</h1><p>Откройте раздел загрузок для проверки допустимого размера.</p><a href="/account/downloads">Вернуться</a>');}
 if(!is_string($_POST['csrf']??null)||!hash_equals($_SESSION['csrf'],$_POST['csrf'])){http_response_code(403);exit;}
 $kind=$_POST['kind']??null;$file=$_FILES['archive']??null;
 try{
  if(!is_string($kind)||!is_array($file)||($file['error']??null)!==UPLOAD_ERR_OK||!is_string($file['tmp_name']??null)||!is_uploaded_file($file['tmp_name']))throw new DomainException('Не удалось загрузить архив. Проверьте лимит размера PHP.');
  PilotImport::archive($kind,$file['tmp_name'],getenv('CB_PILOT_PACKAGES_DIR')?:'');go('/account/downloads?imported=1');
 }catch(DomainException $e){$message=$e->getMessage();}catch(Throwable){$message='Импорт не выполнен. Проверьте ZIP и настройки хостинга.';}
}elseif($_SERVER['REQUEST_METHOD']!=='GET'){http_response_code(405);exit;}
$packages=new PilotPackages(getenv('CB_PILOT_PACKAGES_DIR')?:'');
$kind=$_SERVER['REQUEST_METHOD']==='GET'?($_GET['package']??null):null;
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
$html='<h1>Пилотные загрузки</h1><p>Только для владельца. Тестовые сборки, не коммерческий релиз.</p>'.($message!==''?'<p class="notice">'.h($message).'</p>':(isset($_GET['imported'])?'<p class="notice">Пакет проверен и размещён.</p>':'')).'<div class="grid">';
$html.='</div><section><h2>Готовность хостинга</h2><p>ZIP: '.($ready['zip']?'доступен':'не подключён').' · Хранилище: '.($ready['storage']?'доступно':'недоступно').' · Загрузка файлов: '.($ready['uploads']?'включена':'выключена').'</p><p>Допустимый размер архива: '.h(number_format($ready['limit']/1048576,1,',',' ')).' МБ.</p></section><div class="grid">';
foreach(PilotPackages::TYPES as $k=>[$title,$platform,$filename]){
 $r=$packages->get($k);
 $html.='<article><h3>'.h($title).'</h3><p>'.h($platform).'</p>';
 if($r)$html.='<p>Версия пакета '.h($r['version']).' · '.h(number_format($r['bytes']/1048576,1,',',' ')).' МБ</p><p class="notice">SHA-256: '.h($r['sha256']).'</p><p><a class="btn" href="/account/downloads?package='.h($k).'">Скачать</a></p>';
 else $html.='<p class="muted">Проверенный пакет ещё не размещён.</p>';
 $a=PilotArtifacts::APPROVED[$k];
 $canImport=$ready['zip']&&$ready['storage']&&$ready['uploads']&&$ready['limit']>=$a['bytes'];
 $html.='<details><summary>Разместить утвержденный архив</summary><p><a href="https://github.com/Onix46/call-bridge/actions/artifacts/'.$a['id'].'">Скачать архив из GitHub Actions</a> (нужен доступ к репозиторию).</p><form method="post" enctype="multipart/form-data" action="/account/downloads">'.csrf().'<input type="hidden" name="kind" value="'.h($k).'"><label>Оригинальный ZIP из GitHub<input type="file" name="archive" accept=".zip,application/zip" required></label><button'.($canImport?'':' disabled').'>Проверить и разместить</button></form>'.($canImport?'':'<p class="notice">Настройки хостинга пока не позволяют импортировать этот архив.</p>').'</details></article>';
}
page('Пилотные загрузки',$html.'</div><p><a href="/owner">Управление сервисом</a></p>');
