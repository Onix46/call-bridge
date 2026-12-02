<?php
declare(strict_types=1);
$security=new AuthSecurity(db());
$notice='';
$purpose=$path==='/verify-email'?'verify':'reset';
if($method==='POST'){
 if(!is_string($_POST['csrf']??null)||!hash_equals($_SESSION['csrf'],$_POST['csrf'])){http_response_code(403);page('Ошибка','<h1>Сессия устарела</h1>');}
 try{
  if(!$security->allow('security-post',$_SERVER['REMOTE_ADDR']??'unknown',20,900))throw new DomainException('Слишком много запросов. Повторите позднее.');
  if($path==='/forgot-password'||$path==='/resend-verification'){
   $email=strtolower(trim(is_string($_POST['email']??null)?$_POST['email']:''));
   if(filter_var($email,FILTER_VALIDATE_EMAIL)&&$security->allow('mail-'.$path,$email,3,900)){
    $q=db()->prepare('SELECT id,email FROM accounts WHERE email=?');$q->execute([$email]);$a=$q->fetch(PDO::FETCH_ASSOC);
    if($a){$kind=$path==='/forgot-password'?'reset':'verify';if($kind==='reset'||!$security->state($a['id'])['verified_at'])sendAccountMail($a['email'],$kind,$security->issue($a['id'],$kind));}
   }
   $notice='Если аккаунт существует и отправка доступна, письмо будет отправлено.';
  }else{
   $code=is_string($_POST['code']??null)?$_POST['code']:'';$pass=is_string($_POST['password']??null)?$_POST['password']:null;
   $accepted=$security->consume($code,$purpose,$pass);
   if($accepted&&$purpose==='verify'&&is_string($_SESSION['account']??null))go('/account');
   $notice=$accepted?'Готово. Теперь можно войти в аккаунт.':'Код недействителен или истёк, либо пароль не соответствует требованиям.';
  }
 }catch(DomainException $e){$notice=$e->getMessage();}catch(Throwable $e){$notice='Операция временно недоступна.';}
}elseif($method!=='GET'){http_response_code(405);page('Ошибка','<h1>Метод не поддерживается</h1>');}
$request=in_array($path,['/forgot-password','/resend-verification'],true);
$title=match($path){'/forgot-password'=>'Восстановление пароля','/resend-verification'=>'Подтверждение email','/verify-email'=>'Подтверждение email',default=>'Новый пароль'};
$fields=$request?'<label>Email<input type="email" name="email" required maxlength="254"></label>':'<label>Код из письма<input name="code" required maxlength="64" autocomplete="off"></label>'.($purpose==='reset'?'<label>Новый пароль<input name="password" type="password" minlength="12" maxlength="72" autocomplete="new-password" required></label>':'');
page($title,'<section class="auth"><h1>'.h($title).'</h1><p>'.h($notice).'</p><form method="post" action="'.h($path).'">'.csrf().$fields.'<button>Продолжить</button></form><p><a href="/login">Вход</a></p></section>');
