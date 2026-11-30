<?php
declare(strict_types=1);
function sendAccountMail(string $email,string $kind,string $code):bool{
 $base=rtrim(getenv('CB_PUBLIC_ORIGIN')?:'','/');$from=getenv('CB_MAIL_FROM')?:'';
 if(!preg_match('~^https://[a-zA-Z0-9.-]+(?::[0-9]+)?$~D',$base)||!filter_var($from,FILTER_VALIDATE_EMAIL)||!filter_var($email,FILTER_VALIDATE_EMAIL)||getenv('CB_MAIL_ENABLED')!=='1')return false;
 $path=$kind==='verify'?'/verify-email':'/reset-password';
 $subject=$kind==='verify'?'Call Bridge: email verification':'Call Bridge: password reset';
 return mail($email,$subject,"Open: ".$base.$path."\r\nCode: ".$code."\r\nIf you did not request this, ignore the message.\r\n",['From'=>$from,'Content-Type'=>'text/plain; charset=UTF-8']);
}
