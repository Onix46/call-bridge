<?php
declare(strict_types=1);
foreach(['AuthSecurity','TrialService','ActivationService','LeaseService','BillingService','OwnerAdmin','DeviceActivation','Onboarding'] as $name)require __DIR__.'/../src/'.$name.'.php';
if(PHP_SAPI!=='cli'||getenv('CB_INTEGRATION_TEST')!=='1')throw new RuntimeException('Isolated test database required');
$db=new PDO(getenv('CB_DB_DSN'),getenv('CB_DB_USER'),getenv('CB_DB_PASSWORD'),[PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION,PDO::ATTR_EMULATE_PREPARES=>false]);
if($db->query('SELECT DATABASE()')->fetchColumn()!=='callbridge_ci')throw new RuntimeException('Refusing non-test database');
function check(bool $ok,string $name):void{if(!$ok)throw new RuntimeException($name);echo "PASS: $name\n";}
function denied(callable $f,string $name):void{try{$f();}catch(DomainException $e){check(true,$name);return;}throw new RuntimeException('Expected denial: '.$name);}
function id():string{$h=bin2hex(random_bytes(16));return substr($h,0,8).'-'.substr($h,8,4).'-4'.substr($h,13,3).'-8'.substr($h,17,3).'-'.substr($h,20);}
function account(PDO $db,bool $verified):string{$id=id();$q=$db->prepare('INSERT INTO accounts(id,email,password_hash) VALUES(?,?,?)');$q->execute([$id,$id.'@example.invalid',password_hash('synthetic-test-password',PASSWORD_DEFAULT)]);$db->prepare('INSERT INTO subscriptions(account_id,seat_limit,valid_until) VALUES(?,0,0)')->execute([$id]);$db->prepare('INSERT INTO account_security(account_id,verified_at) VALUES(?,?)')->execute([$id,$verified?time():null]);return $id;}
function sub(PDO $db,string $id):array{$q=$db->prepare('SELECT seat_limit,valid_until FROM subscriptions WHERE account_id=?');$q->execute([$id]);$r=$q->fetch(PDO::FETCH_ASSOC);return [(int)$r['seat_limit'],(int)$r['valid_until']];}
putenv('CB_TRIAL_ENABLED=1');putenv('CB_BILLING_TEST_ENABLED=1');
$a=account($db,false);$b=account($db,true);
$db->exec('INSERT INTO tariff_settings(id,monthly_price_kopecks,trial_days,trial_seats) VALUES(1,29900,14,2)');
$auth=new AuthSecurity($db);$trial=new TrialService($db);
check(!$trial->claim($a),'unverified account cannot claim trial');
$code=$auth->issue($a,'verify');check($auth->consume($code,'verify'),'email verification');check(!$auth->consume($code,'verify'),'verification token single use');
check($trial->claim($a),'verified trial granted');check(!$trial->claim($a),'trial not granted twice');
[$limit,$until]=sub($db,$a);check($limit===2&&$until>time(),'trial seat limit and expiry');
$version=(int)$auth->state($a)['session_version'];$reset=$auth->issue($a,'reset');check($auth->consume($reset,'reset','new-synthetic-password'),'password reset');check((int)$auth->state($a)['session_version']===$version+1,'old web sessions revoked');
check($auth->allow('ci',$a,1,900)&&!$auth->allow('ci',$a,1,900),'request limit');
$activation=new ActivationService($db);
function activate(PDO $db,ActivationService $service,string $id):array{$code=bin2hex(random_bytes(32));$db->prepare('INSERT INTO activation_codes(code_hash,account_id,expires_at) VALUES(?,?,?)')->execute([hash('sha256',$code),$id,time()+600]);$i=$service->redeem($code);denied(fn()=>$service->redeem($code),'activation single use');return $i;}
$i=activate($db,$activation,$a);$j=activate($db,$activation,$a);
$keys=sodium_crypto_sign_keypair();$lease=new LeaseService($db,sodium_crypto_sign_secretkey($keys));
$s1=id();$s2=id();$s3=id();$permit=$lease->issue($i['token'],$s1);
check(sodium_crypto_sign_verify_detached(base64_decode($permit['signature']),base64_decode($permit['payload']),sodium_crypto_sign_publickey($keys)),'license signature');
$lease->issue($j['token'],$s2);denied(fn()=>$lease->issue($i['token'],$s3),'seat quota across installations');
check(is_array($lease->issue($i['token'],$s1)),'existing seat renewal');
$billing=new BillingService($db);
$owner=new OwnerAdmin($db);
$admin=account($db,true);
$db->prepare('INSERT INTO owner_admins(account_id) VALUES(?)')->execute([$admin]);
$initial=$billing->preview($b,1,1);
denied(fn()=>$owner->setAccountPrice($b,$b,1500),'client cannot change own price');
denied(fn()=>$owner->setAccountPrice($admin,$b,0),'zero account price rejected');
$owner->setAccountPrice($admin,$b,1500);
check($billing->preview($b,1,1)['amount']===1500&&$billing->unitPrice($a)===29900&&$billing->unitPrice()===29900,'personal price only applies to the selected account');
denied(fn()=>$billing->create($b,id(),1,1,$initial),'changing the account price invalidates the previous quote');
$owner->setTariff($admin,1000,14,2);
check($billing->preview($b,1,1)['amount']===1500&&$billing->unitPrice($a)===1000&&$billing->unitPrice()===1000,'changing the base price preserves personal prices');
$owner->setAccountPrice($admin,$b,null);
check($billing->preview($b,1,1)['amount']===1000,'clearing personal price restores the current base price');
$owner->setTariff($admin,29900,14,2);
// The general renewal scenarios below start from an existing paid period.
$until+=60;
$db->prepare('UPDATE subscriptions SET valid_until=? WHERE account_id=?')->execute([$until,$a]);
$trialBuyer=account($db,true);
check($trial->claim($trialBuyer),'buyer starts with trial seats');
$trialEnd=sub($db,$trialBuyer)[1];
$owner->setTariff($admin,1000,14,2);
$trialReview=$billing->preview($trialBuyer,1,1);
check($trialReview['amount']===1000&&$trialReview['starts_at']===$trialEnd,'trial buyer can purchase one seat for the next period for 10 rubles');
denied(fn()=>$billing->preview($trialBuyer,3,0),'trial seats are excluded from prorated purchases');
$trialOrder=$billing->create($trialBuyer,id(),1,1,$trialReview);
check($billing->confirmTest($trialOrder['id'],'trial-next','trial-next',$trialOrder['amount'],'RUB')==='paid','one-seat subscription is scheduled after the trial');
$trialPlan=$billing->plan($trialBuyer,time());
check($trialPlan['seat_limit']===2&&$trialPlan['valid_until']===$trialEnd&&$trialPlan['next_seats']===1&&$trialPlan['next_until']===$trialEnd+2592000,'trial stays active and the paid period shows its own seat count and dates');
$trialInstallation=activate($db,$activation,$trialBuyer);
$trialPermit=$lease->issue($trialInstallation['token'],id());
check((int)json_decode(base64_decode($trialPermit['payload']),true)['exp']<=$trialEnd,'trial lease cannot outlast the change of seat count');
$db->prepare('UPDATE subscriptions SET valid_until=? WHERE account_id=?')->execute([time()-1,$trialBuyer]);
$paidPlan=$billing->plan($trialBuyer,time());
check(!$paidPlan['trial']&&$paidPlan['seat_limit']===1&&$paidPlan['next_until']===0,'paid seat limit automatically takes over at the boundary');
$db->prepare('UPDATE seat_leases SET expires_at=0 WHERE installation_id=?')->execute([$trialInstallation['installation']]);
$paidSeat=id();$lease->issue($trialInstallation['token'],$paidSeat);
denied(fn()=>$lease->issue($trialInstallation['token'],id()),'effective paid period enforces its lower seat count');
$owner->setTariff($admin,29900,14,2);
$review=$billing->preview($a,2,1);
check($review['amount']===59800&&$billing->history($a)===[],'review calculates price without creating an order');
$db->exec('UPDATE tariff_settings SET monthly_price_kopecks=39900 WHERE id=1');
denied(fn()=>$billing->create($a,id(),2,1,$review),'review refuses silently changed price');
$db->exec('UPDATE tariff_settings SET monthly_price_kopecks=29900 WHERE id=1');
$stale=$review;$stale['quoted_at']-=300;
denied(fn()=>$billing->create($a,id(),2,1,$stale),'old review is rejected');
$order=$billing->create($a,id(),2,1,$review);check($order['amount']===59800,'order keeps the reviewed price');
denied(fn()=>$billing->confirmTest($order['id'],'wrong','wrong',1,'RUB'),'wrong amount rejected');
check($billing->confirmTest($order['id'],'evt1','pay1',$order['amount'],'RUB')==='paid','renewal confirmed');
$after=sub($db,$a);check($after===[2,$until+2592000],'renewal preserves remaining time');
check($billing->confirmTest($order['id'],'evt1','pay1',$order['amount'],'RUB')==='duplicate','duplicate payment ignored');check(sub($db,$a)===$after,'duplicate does not extend subscription');
check(count($billing->history($b))===0,'other account cannot see orders');
$upgradeReview=$billing->preview($a,3,0);
$upgrade=$billing->create($a,id(),3,0,$upgradeReview);
check($upgrade['amount']>0&&$upgrade['amount']===$upgradeReview['amount'],'upgrade keeps the reviewed prorated price');
check($billing->confirmTest($upgrade['id'],'evt2','pay2',$upgrade['amount'],'RUB')==='paid','upgrade confirmed');check(sub($db,$a)===[3,$after[1]],'upgrade preserves expiry');
require_once __DIR__.'/../src/YooKassaCheckout.php';
denied(fn()=>$billing->preview($b,1,1,'live'),'live billing starts disabled');
putenv('CB_BILLING_LIVE_ENABLED=1');
$owner->setTariff($admin,1000,14,2);
$checkoutOrder=$billing->create($b,id(),1,1,$billing->preview($b,1,1,'live'),'live');
$checkoutId=$checkoutOrder['id'];
check($checkoutOrder['amount']===1000,'live order at the test tariff costs 10 rubles');
$owner->setTariff($admin,29900,14,2);
$paymentId=id();
$payment=[
 'id'=>$paymentId,'test'=>false,'status'=>'pending','paid'=>false,
 'recipient'=>['account_id'=>'123456'],'metadata'=>['callbridge_order_id'=>$checkoutId],
 'amount'=>['value'=>'10.00','currency'=>'RUB'],
 'confirmation'=>['confirmation_url'=>'https://yoomoney.ru/checkout/example'],
];
$calls=[];$lost=true;
$request=static function(string $path,?array $payload=null,?string $key=null)use(&$payment,&$calls,&$lost):array{
 $calls[]=[$path,$payload,$key];
 if($lost){$lost=false;throw new RuntimeException('Simulated network failure');}
 return $payment;
};
$checkout=new YooKassaCheckout($db,'123456',7,'service','https://example.invalid/account/billing',$request);
denied(fn()=>$checkout->open($a,$checkoutId),'cannot open another customer’s checkout');
try{$checkout->open($b,$checkoutId);throw new LogicException('Expected network failure');}catch(RuntimeException $e){check($e->getMessage()==='Simulated network failure','network failure leaves checkout retryable');}
check($checkout->open($b,$checkoutId)['url']==='https://yoomoney.ru/checkout/example','live checkout returns provider payment page');
check($calls[0]===$calls[1]&&$calls[1][2]===$checkoutId,'payment creation retries the original body with the same idempotency key');
check($calls[1][1]['receipt']['items'][0]['amount']===$payment['amount']
 &&$calls[1][1]['receipt']['items'][0]['vat_code']===7
 &&$calls[1][1]['receipt']['customer']['email']===$b.'@example.invalid','receipt matches the order and uses the configured VAT and verified account email');
try{$checkout->notify($paymentId,'payment.succeeded');throw new LogicException('Expected pending payment rejection');}
catch(RuntimeException $e){check(sub($db,$b)===[0,0],'webhook alone cannot activate an unpaid order');}
$payment['status']='succeeded';$payment['paid']=true;$payment['captured_at']=gmdate('Y-m-d\TH:i:s\Z');
$payment['test']=true;
try{$checkout->notify($paymentId,'payment.succeeded');throw new LogicException('Expected test payment rejection');}
catch(RuntimeException $e){check(sub($db,$b)===[0,0],'live order cannot be paid with a sandbox response');}
$payment['test']=false;
$payment['amount']['value']='9.00';
try{$checkout->notify($paymentId,'payment.succeeded');throw new LogicException('Expected incorrect amount rejection');}
catch(RuntimeException $e){check(sub($db,$b)===[0,0],'different payment amount cannot activate a subscription');}
$payment['amount']['value']='10.00';
// Pausing new payments must not block settlement for an already issued checkout.
putenv('CB_BILLING_LIVE_ENABLED=0');
$checkout->notify($paymentId,'payment.succeeded');
$paidSub=sub($db,$b);
check($paidSub[0]===1&&$paidSub[1]>time(),'verified live payment grants the purchased subscription while checkout is paused');
$checkout->notify($paymentId,'payment.succeeded');
check(sub($db,$b)===$paidSub,'repeated live notification does not extend the subscription twice');
$db->prepare('UPDATE subscriptions SET seat_limit=0,valid_until=0 WHERE account_id=?')->execute([$b]);
$device=new DeviceActivation($db);$verifier=bin2hex(random_bytes(32));$request=$device->begin(hash('sha256',$verifier));check($device->poll($request,$verifier)===null,'device waits for approval');denied(fn()=>$device->poll($request,str_repeat('0',64)),'wrong verifier denied');denied(fn()=>$device->approve($request,$b),'inactive account cannot approve');$device->approve($request,$a);denied(fn()=>$device->approve($request,$a),'duplicate approval denied');$di=$device->poll($request,$verifier);check(is_array($di)&&strlen($di['token'])===64,'device installation issued');denied(fn()=>$device->poll($request,$verifier),'device exchange single use');$expired=$device->begin(hash('sha256',$verifier));$db->prepare('UPDATE device_activation SET expires_at=0 WHERE id=?')->execute([$expired]);denied(fn()=>$device->poll($expired,$verifier),'expired device request denied');
$wizard=new Onboarding($db);
$now=time();
$empty=array_fill_keys(Onboarding::FIELDS,0);
check($wizard->forAccount($a,$now)['pending']==='server','issuing installation credentials does not confirm the server');
denied(fn()=>$wizard->report(str_repeat('0',64),$empty,$now),'invalid onboarding bearer denied');
try {
 $wizard->report($di['token'],$empty+['device_name'=>'Private'],$now);
 throw new RuntimeException('Unexpected onboarding field accepted');
} catch(InvalidArgumentException $e) {check(true,'onboarding rejects extra fields');}
$wizard->report($di['token'],$empty,$now);
check($wizard->forAccount($a,$now)['pending']==='workstation','gateway confirms installation and sign-in');
$wizard->report($di['token'],array_replace($empty,['workstation'=>$now,'widget'=>$now]),$now);
check($wizard->forAccount($a,$now)['pending']==='android','widget confirmed before phone');
$wizard->report($di['token'],array_replace($empty,['phone'=>$now,'route'=>$now]),$now);
check($wizard->forAccount($a,$now)['pending']==='test','route without receipt does not complete onboarding');
$wizard->report($i['token'],array_replace($empty,['test'=>$now]),$now);
check($wizard->forAccount($a,$now)['pending']==='test','separate installations cannot combine milestones');
$wizard->report($di['token'],array_replace($empty,['test'=>$now]),$now);
check($wizard->forAccount($a,$now+3600)['pending']===false,'brief silence preserves completed onboarding');
$later=$now+86400;
$wizard->report($di['token'],array_replace($empty,['widget'=>$later]),$later);
$status=$wizard->forAccount($a,$later);
check($status['offline']===['phone']&&$status['pending']===false,'only overdue phone returns');
$wizard->report($di['token'],array_replace($empty,['phone'=>$later]),$later);
check($wizard->forAccount($a,$later)['offline']===[],'phone recovery clears warning without repeating test');
check($wizard->forAccount($b,$later)['pending']==='server','onboarding isolated between accounts');
$owner=new OwnerAdmin($db);denied(fn()=>$owner->dashboard($b),'non-owner denied');
$db->prepare('INSERT INTO owner_admins(account_id) VALUES(?)')->execute([$b]);$owner->setSubscription($b,$a,0,0);denied(fn()=>$lease->issue($i['token'],$s1),'inactive subscription denied');
require __DIR__.'/client-onboarding-http.php';
echo "MySQL integration checks completed\n";
