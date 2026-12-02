<?php
declare(strict_types=1);
require __DIR__.'/../../deploy/reg-host-config.php';

function check(bool $valid):void {if(!$valid)throw new RuntimeException('Client pilot config assertion failed');}
$root=sys_get_temp_dir().'/cb-client-pilot-'.bin2hex(random_bytes(6));
mkdir($root,0700);
try{
 foreach(['CB_OPEN_REGISTRATION','CB_MAIL_ENABLED','CB_TRIAL_ENABLED','CB_DEVICE_ACTIVATION_ENABLED','CB_BILLING_TEST_ENABLED'] as $flag)putenv($flag.'=0');
 cbEnableClientPilot($root);
 check(getenv('CB_OPEN_REGISTRATION')==='0');
 file_put_contents($root.'/client-pilot-enabled',"1\n");
 chmod($root.'/client-pilot-enabled',0600);
 file_put_contents($root.'/mail-from.txt','tester@example.invalid');
 chmod($root.'/mail-from.txt',0600);
 cbEnableClientPilot($root);
 check(getenv('CB_OPEN_REGISTRATION')==='0');
 file_put_contents($root.'/mail-from.txt','tester@xn--80ab3bgmd.xn--p1ai');
 cbEnableClientPilot($root);
 check(getenv('CB_MAIL_FROM')==='tester@xn--80ab3bgmd.xn--p1ai');
 foreach(['CB_OPEN_REGISTRATION','CB_MAIL_ENABLED','CB_TRIAL_ENABLED','CB_DEVICE_ACTIVATION_ENABLED'] as $flag)check(getenv($flag)==='1');
 check(getenv('CB_BILLING_TEST_ENABLED')==='0');
 echo "Client pilot host settings: OK\n";
}finally{
 foreach(['mail-from.txt','client-pilot-enabled'] as $file)if(is_file($root.'/'.$file))unlink($root.'/'.$file);
 rmdir($root);
}
