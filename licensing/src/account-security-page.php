<?php
declare(strict_types=1);
$security=new AuthSecurity(db());
$notice='';
$purpose=$path==='/verify-email'?'verify':'reset';
if($purpose==='verify')header('Cache-Control: no-store');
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
   if($purpose==='verify'){
    // A mail client can copy the label, wrap the code, or add surrounding space.
    $code=strlen($code)<=512?(preg_replace('/\A[\s\p{Z}]*(?:Code|Код)[\s\p{Z}]*:/iu','',$code)??''):'';
    $code=strtolower(preg_replace('/[\s\p{Z}]+/u','',$code)??'');
   }elseif($pass===null||!AuthSecurity::passwordAllowed($pass)){
    throw new DomainException('Введите новый пароль длиной от 6 символов.');
   }
   $accepted=$security->consume($code,$purpose,$pass);
   if($accepted&&$purpose==='verify'&&is_string($_SESSION['account']??null))go('/account');
   $notice=$accepted?'Готово. Теперь можно войти в аккаунт.':'Код недействителен или истёк. Используйте код из последнего письма или запросите новый.';
  }
 }catch(DomainException $e){$notice=$e->getMessage();}catch(Throwable $e){$notice='Операция временно недоступна.';}
}elseif($method!=='GET'){http_response_code(405);page('Ошибка','<h1>Метод не поддерживается</h1>');}
$request=in_array($path,['/forgot-password','/resend-verification'],true);
$title=match($path){'/forgot-password'=>'Восстановление пароля','/resend-verification'=>'Подтверждение email','/verify-email'=>'Подтверждение email',default=>'Новый пароль'};
$fields=$request?'<label>Email<input type="email" name="email" required maxlength="254" autocomplete="email"></label>':'<label>Код из последнего письма<input name="code" required autocomplete="off" spellcheck="false" autocapitalize="off"'.($purpose==='reset'?' maxlength="64"':'').'></label>'.($purpose==='reset'?passwordField('Новый пароль','new-password'):'');
[$link,$label]=match($path){
 '/verify-email'=>['/resend-verification','Запросить новый код'],
 '/resend-verification'=>['/verify-email','Ввести код из письма'],
 '/reset-password'=>['/forgot-password','Запросить новый код'],
 default=>['/reset-password','Ввести код из письма']
};
$action=match($path){'/verify-email'=>'Подтвердить email','/reset-password'=>'Сохранить новый пароль',default=>'Отправить письмо'};
page($title,'<section class="auth"><h1>'.h($title).'</h1>'.($notice!==''?'<p role="status">'.h($notice).'</p>':'').'<form method="post" action="'.h($path).'"'.($purpose==='verify'?' id="verify-email-form"':'').'>'.csrf().$fields.'<button class="btn">'.h($action).'</button></form><p><a class="aux-btn" href="'.h($link).'">'.h($label).'</a></p><p><a href="/login">Вход</a></p></section>',true);
