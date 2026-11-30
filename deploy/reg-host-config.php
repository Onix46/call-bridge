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
 putenv('CB_DB_DSN=mysql:unix_socket=/var/run/mysqld/mysqld.sock;dbname=u3592131_callbridge;charset=utf8mb4');
 putenv('CB_DB_USER=u3592131_callbridge_user');
 putenv('CB_PUBLIC_ORIGIN=https://xn--80ab3bgmd.xn--p1ai');
 foreach(['CB_OPEN_REGISTRATION','CB_OWNER_ENABLED','CB_MAIL_ENABLED','CB_TRIAL_ENABLED','CB_BILLING_TEST_ENABLED','CB_DEVICE_ACTIVATION_ENABLED'] as $flag)putenv($flag.'=0');
}
