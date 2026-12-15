import http from 'node:http';
import {spawn} from 'node:child_process';
import {join} from 'node:path';
import QRCode from 'qrcode';
import {phoneInvite,workstationInvite} from './invite.mjs';
import {readFileSync,writeFileSync,renameSync} from 'node:fs';
import {randomBytes} from 'node:crypto';
import {changeConfig} from './admin-config.mjs';
import {sameToken} from './routing.mjs';
import {maxExcelBytes} from './clients.mjs';
export function startAdmin(getConfig,applyConfig,clients,crm,pairing,license,publishClientFields){
 let activating=false, excelBusy=false, crmBusy=false;
 const secret=randomBytes(32).toString('hex');
 const origin='http://127.0.0.1:8766';
 const html=readFileSync(new URL('./admin.html',import.meta.url),'utf8');
 const css=readFileSync(new URL('./admin.css',import.meta.url),'utf8');
 const js=readFileSync(new URL('./admin.js',import.meta.url),'utf8');
 const app=http.createServer(async(req,res)=>{
 const send=(code,data,type='application/json',headers={})=>{res.writeHead(code,{'Content-Type':type,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'self'; img-src data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'",'Referrer-Policy':'same-origin',...headers});res.end(type==='application/json'?JSON.stringify(data):data);};
 if(req.headers.host!=='127.0.0.1:8766')return send(403,{});
 if(req.method==='GET'&&req.url==='/')return send(200,html,'text/html; charset=utf-8');
 if(req.method==='GET'&&req.url==='/admin.js')return send(200,js,'text/javascript; charset=utf-8');
 if(req.method==='GET'&&req.url==='/admin.css')return send(200,css,'text/css; charset=utf-8');
 if(req.method!=='POST'||req.headers.origin!==origin||!sameToken(req.headers.authorization?.replace(/^Bearer /,''),secret))return send(403,{error:'Нет доступа'});
 try{
 if(req.url==='/trust-certificate'){
  const root=license.setup().addresses.length?license.trustCertificate?.():null;
  if(!root)return send(404,{error:'Локальный корневой сертификат недоступен'});
  return send(200,root.raw,'application/pkix-cert',{'Content-Disposition':'attachment; filename="callbridge-ca.cer"'});
 }
 if(req.url==='/import-excel'||req.url==='/reload-excel'){
  if(excelBusy)return send(409,{error:'Подождите, пока завершится загрузка Excel'});
  excelBusy=true;
  try{
   if(req.url==='/reload-excel')await clients.reload();
   else{
    const length=Number(req.headers['content-length']);
    if(!Number.isSafeInteger(length)||length<1||length>maxExcelBytes)return send(413,{error:'Выберите файл .xlsx размером до 8 МБ'});
    if(req.headers['content-type']!=='application/octet-stream')return send(415,{error:'Ожидается файл .xlsx'});
    const chunks=[];let received=0;
    for await(const chunk of req){
     received+=chunk.length;
     if(received>maxExcelBytes)return send(413,{error:'Файл превышает 8 МБ'});
     chunks.push(chunk);
    }
    await clients.importFile(Buffer.concat(chunks,received));
   }
   publishClientFields();
   return send(200,clients.status());
  }finally{excelBusy=false;}
 }
 let body='';for await(const chunk of req){body+=chunk;if(Buffer.byteLength(body)>262144)return send(413,{});}
 const action=JSON.parse(body||'{}');
 if(req.url==='/onboarding-test-call'){
 const count=license.onboardingTest();
 return count?send(200,{count}):send(409,{error:'Подключите телефон и виджет и сохраните маршрут между ними.'});
 }
 if(req.url==='/test-call'){
 const count=license.testCall();
 return count?send(200,{count}):send(409,{error:'Нет рабочих мест в сети. Сначала подключите виджет.'});
 }
 if(req.url==='/setup-status')return send(200,license.setup());
 if(req.url==='/license-status')return send(200,await license.status());
 if(req.url==='/license-logout'){
  if(activating)return send(409,{error:'Дождитесь окончания входа в аккаунт.'});
  return send(200,license.signOut());
 }
 if(['/device-start','/device-poll','/device-cancel'].includes(req.url)){
 if(activating)return send(409,{error:'Активация уже выполняется'});
 activating=true;try{return send(200,await (req.url==='/device-start'?license.deviceStart():req.url==='/device-poll'?license.devicePoll():license.deviceCancel()));}finally{activating=false;}
 }
 if(req.url==='/activate'){
 if(activating)return send(409,{error:'Активация уже выполняется'});
 activating=true;try{return send(200,await license.activate(action.code));}finally{activating=false;}
 }
 if(req.url==='/crm-config'){
  if(crmBusy)return send(409,{error:'Дождитесь окончания настройки Битрикс24.'});
  crmBusy=true;
  try {
   const status=action.webhook===null?crm.disable():await crm.save(action.webhook);
   publishClientFields();
   return send(200,status);
  } finally {crmBusy=false;}
 }
 if(req.url==='/config')return send(200,getConfig());
 if(req.url==='/workstation-invite'){
 const s=license.setup();if(!s.secure||s.localOnly||!s.addresses.includes(action.address))throw Error('Выберите защищенный адрес шлюза');
 const {code,expiresIn}=pairing.issue('workstations',getConfig().workstations.find(d=>d.id===action.id));
 return send(200,{invite:workstationInvite(action.address,code),expiresIn});
 }
 if(req.url==='/phone-qr'){
 const s=license.setup();if(!s.secure||s.localOnly)throw Error('Сначала настройте защищенную сеть');
 if(!s.addresses.includes(action.address))throw Error('Выберите локальный адрес шлюза');
 const device=getConfig().phones.find(d=>d.id===action.id);const {code}=pairing.issue('phones',device);
 const qr=await QRCode.toDataURL(phoneInvite(action.address,code,s.tls.fingerprint.replace(/:/g,'').toLowerCase()),{width:620,margin:4,errorCorrectionLevel:'M'});
 return send(200,{qr,expiresIn:300});
 }
 if(req.url==='/pair-code'){
 if(!['phones','workstations'].includes(action.kind))return send(400,{});
 return send(200,pairing.issue(action.kind,getConfig()[action.kind].find(d=>d.id===action.id)));
 }
 if(req.url==='/change'){
 const next=changeConfig(getConfig(),action);
 writeFileSync('local-config.json.tmp',JSON.stringify(next,null,2),{mode:0o600});renameSync('local-config.json.tmp','local-config.json');applyConfig(next);return send(200,next);
 }
 return send(404,{});
 }catch(e){return send(400,{error:String(e.message).slice(0,200)});}
 });
 app.listen(8766,'127.0.0.1',()=>{
  const url=origin+'/#'+secret;
  console.log('Локальное управление: '+url);
  if(process.platform==='win32'&&process.env.CALL_BRIDGE_OPEN_ADMIN==='1'&&process.env.SystemRoot){
   const browser=spawn(join(process.env.SystemRoot,'explorer.exe'),[url],{stdio:'ignore',windowsHide:true});
   browser.on('error',()=>console.warn('Откройте ссылку локального управления из этого окна.'));
   browser.unref();
  }
 });
 return app;
}
