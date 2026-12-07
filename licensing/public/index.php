<?php
declare(strict_types=1);
require __DIR__.'/../src/LeaseService.php';
require __DIR__.'/../src/ActivationService.php';

require_once __DIR__.'/../src/DeviceActivation.php';
require_once __DIR__.'/../src/AuthSecurity.php';
require_once __DIR__.'/../src/Onboarding.php';
header('Cache-Control: no-store');
function reply(int $status,array $body): never {http_response_code($status);echo json_encode($body);exit;}
if(($_SERVER['HTTPS']??'')!=='on' && ($_SERVER['HTTPS']??'')!=='1')reply(403,['error'=>'HTTPS required']);
function bearerToken(): string {
 $auth=$_SERVER['HTTP_AUTHORIZATION']??$_SERVER['REDIRECT_HTTP_AUTHORIZATION']??'';
 if(!preg_match('/^Bearer ([a-f0-9]{64})$/D',$auth,$m))reply(401,[]);
 return $m[1];
}
$path=parse_url($_SERVER['REQUEST_URI'],PHP_URL_PATH);
if(!str_starts_with($path,'/v1/')){require __DIR__.'/site.php';exit;}
header('Content-Type: application/json');
if($path==='/v1/billing/yookassa'){
 if($_SERVER['REQUEST_METHOD']!=='POST'){header('Allow: POST');reply(405,[]);}
 if(!getenv('CB_YOOKASSA_LIVE_CONFIG'))reply(404,[]);
 require_once __DIR__.'/../src/YooKassaCheckout.php';
 $raw=file_get_contents('php://input',false,null,0,16385);
 if($raw===false||strlen($raw)>16384)reply(413,[]);
 try{
  $notice=json_decode($raw,true,12,JSON_THROW_ON_ERROR);
  $event=$notice['event']??null;
  $paymentId=$notice['object']['id']??null;
  if(($notice['type']??null)!=='notification'||!YooKassaCheckout::validId($paymentId)
     ||!in_array($event,['payment.succeeded','payment.canceled'],true))reply(400,[]);
  $db=new PDO(getenv('CB_DB_DSN'),getenv('CB_DB_USER'),getenv('CB_DB_PASSWORD'),[PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION,PDO::ATTR_EMULATE_PREPARES=>false]);
  $checkout=YooKassaCheckout::configured($db);
  if($checkout===null)reply(503,[]);
  $checkout->notify($paymentId,$event);
  reply(200,[]);
 }catch(JsonException $e){reply(400,[]);}
 catch(Throwable $e){error_log('Call Bridge: YooKassa notification verification failed.');reply(503,[]);}
}
if(in_array($path,['/v1/widget-version','/v1/windows-version'],true)){
 if($_SERVER['REQUEST_METHOD']!=='GET'){header('Allow: GET');reply(405,[]);}
 $widget=$path==='/v1/widget-version';
 if($widget)header('Access-Control-Allow-Origin: *');
 require_once __DIR__.'/../src/PilotPackages.php';
 $packages=new PilotPackages(getenv('CB_PILOT_PACKAGES_DIR')?:'');
 $package=$packages->getApproved($widget?'widget':'windows');
 if(!$package)reply(404,[]);
 if($widget){
  $file=$packages->openVerified($package);
  if(!$file)reply(503,[]);
  fclose($file);
 }
 reply(200,['version'=>$package['version']]);
}
if($path==='/v1/installation/account'){
 if($_SERVER['REQUEST_METHOD']!=='GET'){header('Allow: GET');reply(405,[]);}
 $token=bearerToken();
 try {
  $db=new PDO(getenv('CB_DB_DSN'),getenv('CB_DB_USER'),getenv('CB_DB_PASSWORD'),[PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION,PDO::ATTR_EMULATE_PREPARES=>false]);
  $query=$db->prepare('SELECT a.email FROM installations i JOIN accounts a ON a.id=i.account_id WHERE i.token_hash=?');
  $query->execute([hash('sha256',$token)]);
  $email=$query->fetchColumn();
  if(!is_string($email))reply(403,[]);
  reply(200,['email'=>$email]);
 } catch(Throwable $e) {
  reply(503,['error'=>'Service unavailable']);
 }
}
if($_SERVER['REQUEST_METHOD']!=='POST' || !in_array($path,['/v1/lease','/v1/activate','/v1/device/start','/v1/device/poll','/v1/onboarding'],true))reply(404,[]);
$raw=file_get_contents('php://input',false,null,0,2049);
if($raw===false||strlen($raw)>2048)reply(413,[]);
try {
 $body=json_decode($raw,true,8,JSON_THROW_ON_ERROR);
 if(str_starts_with($path,'/v1/device/')){
  if(getenv('CB_DEVICE_ACTIVATION_ENABLED')!=='1')reply(404,[]);
  $db=new PDO(getenv('CB_DB_DSN'),getenv('CB_DB_USER'),getenv('CB_DB_PASSWORD'),[PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION,PDO::ATTR_EMULATE_PREPARES=>false]);
  $security=new AuthSecurity($db);$start=$path==='/v1/device/start';
  if(!$security->allow($start?'device-start':'device-poll',$_SERVER['REMOTE_ADDR']??'unknown',$start?20:240,600))reply(429,[]);
  $service=new DeviceActivation($db);
  if($start){if(!is_array($body)||array_keys($body)!==['challenge']||!is_string($body['challenge']))reply(400,[]);reply(200,['id'=>$service->begin($body['challenge'])]);}
  if(!is_array($body)||array_keys($body)!==['id','verifier']||!is_string($body['id'])||!is_string($body['verifier']))reply(400,[]);
  $result=$service->poll($body['id'],$body['verifier']);reply($result===null?202:200,$result??['pending'=>true]);
 }
 if($path==='/v1/onboarding'){
  $token=bearerToken();
  if(!is_array($body))reply(400,[]);
  $db=new PDO(getenv('CB_DB_DSN'),getenv('CB_DB_USER'),getenv('CB_DB_PASSWORD'),[PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION,PDO::ATTR_EMULATE_PREPARES=>false]);
  if(!(new AuthSecurity($db))->allow('onboarding-ip',$_SERVER['REMOTE_ADDR']??'unknown',600,600))reply(429,[]);
  (new Onboarding($db))->report($token,$body,time());
  reply(200,['ok'=>true]);
 }
 if($path==='/v1/activate'){
  if(!is_array($body)||array_keys($body)!==['code']||!is_string($body['code']))reply(400,['error'=>'Invalid request']);
  $db=new PDO(getenv('CB_DB_DSN'),getenv('CB_DB_USER'),getenv('CB_DB_PASSWORD'),[PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION,PDO::ATTR_EMULATE_PREPARES=>false]);
  if(!(new AuthSecurity($db))->allow('activation-code-ip',$_SERVER['REMOTE_ADDR']??'unknown',30,600))reply(429,[]);
  reply(200,(new ActivationService($db))->redeem($body['code']));
 }
 if(!is_array($body)||array_keys($body)!==['seat']||!is_string($body['seat']))reply(400,['error'=>'Invalid request']);
 $token=bearerToken();
 $db=new PDO(getenv('CB_DB_DSN'),getenv('CB_DB_USER'),getenv('CB_DB_PASSWORD'),[PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION,PDO::ATTR_EMULATE_PREPARES=>false]);
 $key=base64_decode(getenv('CB_SIGNING_KEY')?:'',true);
 if($key===false)throw new RuntimeException('Invalid configuration');
 reply(200,(new LeaseService($db,$key))->issue($token,$body['seat']));
}catch(JsonException|InvalidArgumentException $e){reply(400,['error'=>'Invalid request']);}
catch(DomainException $e){reply(403,['error'=>$e->getMessage()]);}
catch(Throwable $e){reply(503,['error'=>'Service unavailable']);}
