<?php
declare(strict_types=1);
// Only for the explicitly selected Call Bridge hosting account.
function cbHostConfig(): void {
 $dir='/var/www/u3592131/data/callbridge-private';
 foreach(['db-password.txt'=>'CB_DB_PASSWORD','signing-key.txt'=>'CB_SIGNING_KEY'] as $name=>$env){
  $file=$dir.'/'.$name;
  if(is_link($file)||!is_file($file)||(fileperms($file)&0077)!==0)throw new RuntimeException('Private configuration unavailable');
  $value=rtrim((string)file_get_contents($file),"\r\n");
  if($value==='')throw new RuntimeException('Private configuration unavailable');
  putenv($env.'='.$value);
 }
 putenv('CB_PILOT_PACKAGES_DIR='.$dir.'/pilot-packages');
 putenv('CB_SITE_DOCUMENTS_DIR='.$dir.'/site-documents');
 putenv('CB_DB_DSN=mysql:unix_socket=/var/run/mysqld/mysqld.sock;dbname=u3592131_callbridge;charset=utf8mb4');
 putenv('CB_DB_USER=u3592131_callbridge_user');
 putenv('CB_PUBLIC_ORIGIN=https://xn--80ab3bgmd.xn--p1ai');
 putenv('CB_MAIL_FROM=');
 foreach(['opera-addon-slug.txt'=>'CB_OPERA_ADDON_SLUG','rustore-enabled'=>'CB_RUSTORE_ENABLED'] as $name=>$env){
  $file=$dir.'/'.$name;
  putenv($env.'=');
  if(is_file($file)&&!is_link($file)&&(fileperms($file)&0077)===0&&filesize($file)<=64){
   putenv($env.'='.trim((string)file_get_contents($file)));
  }
 }
 foreach(['CB_OPEN_REGISTRATION','CB_OWNER_ENABLED','CB_MAIL_ENABLED','CB_TRIAL_ENABLED','CB_BILLING_TEST_ENABLED','CB_DEVICE_ACTIVATION_ENABLED'] as $flag)putenv($flag.'=0');
 // Enable owner access only after local enrollment.
 $marker=$dir.'/owner-enabled';
 if(is_file($marker)&&!is_link($marker)&&(fileperms($marker)&0077)===0&&trim((string)file_get_contents($marker))==='1'){
  $mfa=$dir.'/owner-mfa-key.txt';
  if(is_link($mfa)||!is_file($mfa)||(fileperms($mfa)&0077)!==0)throw new RuntimeException('Owner configuration unavailable');
  $encoded=trim((string)file_get_contents($mfa));
  $key=base64_decode($encoded,true);
  if(!is_string($key)||strlen($key)!==SODIUM_CRYPTO_SECRETBOX_KEYBYTES)throw new RuntimeException('Owner configuration unavailable');
  putenv('CB_MFA_KEY='.$encoded);
  putenv('CB_OWNER_ENABLED=1');
  putenv('CB_DEVICE_ACTIVATION_ENABLED=1');
 }
 cbEnableClientPilot($dir);
}

function cbEnableClientPilot(string $dir): void {
 $marker=$dir.'/client-pilot-enabled';
 $sender=$dir.'/mail-from.txt';
 if(is_link($marker)||!is_file($marker)||(fileperms($marker)&0077)!==0||trim((string)file_get_contents($marker))!=='1')return;
 if(is_link($sender)||!is_file($sender)||(fileperms($sender)&0077)!==0)return;
 $mail=trim((string)file_get_contents($sender));
 if(!filter_var($mail,FILTER_VALIDATE_EMAIL)||!str_ends_with(strtolower($mail),'@xn--80ab3bgmd.xn--p1ai'))return;
 putenv('CB_MAIL_FROM='.$mail);
 foreach(['CB_OPEN_REGISTRATION','CB_MAIL_ENABLED','CB_TRIAL_ENABLED','CB_DEVICE_ACTIVATION_ENABLED'] as $flag)putenv($flag.'=1');
}
