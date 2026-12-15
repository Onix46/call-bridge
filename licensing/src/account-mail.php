<?php
declare(strict_types=1);
function sendAccountMail(string $email,string $kind,string $code):bool{
 $base=rtrim(getenv('CB_PUBLIC_ORIGIN')?:'','/');$from=getenv('CB_MAIL_FROM')?:'';
 if(!preg_match('~^https://[a-zA-Z0-9.-]+(?::[0-9]+)?$~D',$base)||!filter_var($from,FILTER_VALIDATE_EMAIL)||!filter_var($email,FILTER_VALIDATE_EMAIL)||getenv('CB_MAIL_ENABLED')!=='1')return false;
 $verify=$kind==='verify';
 $subject=$verify?'— подтвердите почту':'— восстановление пароля';
 $link=$base.($verify?'/verify-email#verify='.$code:'/reset-password');
 $instructions=$verify
  ?"Чтобы подтвердить адрес электронной почты, откройте ссылку:\r\n{$link}\r\n\r\nМожно также ввести код вручную на странице подтверждения."
  :"Чтобы задать новый пароль, откройте страницу и введите код:\r\n{$link}";
 $body=$instructions."\r\n\r\nКод: ".$code."\r\n\r\nЕсли вы не запрашивали это письмо, просто проигнорируйте его.\r\n";
 return mail($email,'Call Bridge =?UTF-8?B?'.base64_encode($subject).'?=',$body,['From'=>$from,'MIME-Version'=>'1.0','Content-Type'=>'text/plain; charset=UTF-8']);
}
