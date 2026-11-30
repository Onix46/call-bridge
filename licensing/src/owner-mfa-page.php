<?php
declare(strict_types=1);
require_once __DIR__.'/OwnerMfa.php';
if($method==='POST'&&($_POST['op']??'')==='owner_mfa'){
 if(!is_string($_POST['csrf']??null)||!hash_equals($_SESSION['csrf'],$_POST['csrf'])){http_response_code(403);page('Ошибка','<h1>Сессия устарела</h1>');}
 try{
  $security=new AuthSecurity(db());$code=is_string($_POST['code']??null)?$_POST['code']:'';
  if(!$security->allow('owner-mfa-id',$id,8,900)||!$security->allow('owner-mfa-ip',$_SERVER['REMOTE_ADDR']??'unknown',20,900))throw new DomainException('Слишком много попыток.');
  if(!OwnerMfa::verify(db(),$id,$code))throw new DomainException('Неверный или повторно использованный код.');
  session_regenerate_id(true);$_SESSION['owner_mfa_until']=time()+900;$_SESSION['csrf']=bin2hex(random_bytes(32));go('/owner');
 }catch(DomainException $e){$mfaError=$e->getMessage();}catch(Throwable $e){$mfaError='Двухфакторная проверка недоступна.';}
}
page('Подтверждение входа','<section class="auth"><h1>Код приложения-аутентификатора</h1><p>'.h($mfaError??'Введите текущий шестизначный код.').'</p><form method="post" action="/owner">'.csrf().'<input type="hidden" name="op" value="owner_mfa"><label>Код<input name="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6" required></label><button>Подтвердить</button></form></section>');
