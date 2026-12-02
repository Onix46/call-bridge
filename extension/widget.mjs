export function parseGateway(value){const u=new URL(value.trim());if(!['https:','http:','ws:','wss:'].includes(u.protocol)||u.username||u.password||u.search||u.hash||!['/','/ws'].includes(u.pathname))throw Error('Проверьте адрес шлюза');const secure=['https:','wss:'].includes(u.protocol);if(!secure&&!['127.0.0.1','localhost'].includes(u.hostname))throw Error('Для сети требуется HTTPS');const address=new URL(u.href);address.protocol=secure?'wss:':'ws:';address.pathname='/ws';const pair=new URL(u.href);pair.protocol=secure?'https:':'http:';pair.pathname='/pair';return {address:address.href,pair:pair.href,permission:pair.protocol+'//'+pair.hostname+'/*'};}
export function appendCall(calls,event){if(typeof event.id!=='string'||!event.id||calls.some(c=>c.id===event.id))return calls;return [event,...calls].slice(0,20);}
export function parseInvite(value){try{if(typeof value!=='string'||value.length>2048)throw Error();const p=JSON.parse(value);if(p.v!==1||p.kind!=='workstations'||typeof p.address!=='string'||typeof p.code!=='string'||!/^[a-f0-9]{32}$/.test(p.code))throw Error();const u=new URL(p.address);if(u.protocol!=='https:'||u.username||u.password||u.search||u.hash||u.pathname!=='/')throw Error();return {address:u.origin,code:p.code};}catch{throw Error('Некорректное приглашение рабочего места');}}

export async function probeGateway(value,{request=fetch}={}){const g=parseGateway(value);if(!g.pair.startsWith('https:'))throw Error('Для проверки требуется HTTPS');const r=await request(new URL('/health',g.pair).href,{method:'GET',redirect:'error',credentials:'omit',cache:'no-store',signal:AbortSignal.timeout(5000)});if(!r.ok)throw Error('Сервер не отвечает');const j=await r.json();if(j.service!=='call-bridge'||j.version!==1)throw Error('Неизвестный сервер');return true;}

export function connectionScreen({address,token,editing=false}){return typeof address==='string'&&address.length>0&&typeof token==='string'&&/^[a-f0-9]{64}$/.test(token)?'workspace':editing?'setup':'welcome';}

export function connectionProblem({opened,ready,code,reason}) {
 if(code===1008&&reason==='License unavailable')return 'license';
 if(code===1008)return 'credentials';
 if(!opened)return 'transport';
 return ready?'disconnected':'timeout';
}

const pilotOrigin='https://xn--80ab3bgmd.xn--p1ai';
export const pilotWidgetDownloads=pilotOrigin+'/account/start#widget';

function versionParts(version){
 if(typeof version!=='string'||!/^(0|[1-9][0-9]{0,4})(\.(0|[1-9][0-9]{0,4})){0,3}$/.test(version))throw Error('Invalid extension version');
 const parts=version.split('.').map(Number);
 if(parts.some(part=>part>65535))throw Error('Invalid extension version');
 return parts;
}

function isNewer(candidate,installed){
 const newer=versionParts(candidate),current=versionParts(installed);
 for(let i=0;i<4;i++){
  const difference=(newer[i]??0)-(current[i]??0);
  if(difference!==0)return difference>0;
 }
 return false;
}

export async function checkWidgetUpdate(browser,installed,{request=fetch}={}){
 const info=await browser.management?.getSelf?.();
 if(info?.installType==='normal'||info?.installType==='admin'){
  const result=await browser.runtime.requestUpdateCheck();
  if(result?.status==='update_available'&&isNewer(result.version,installed))return {state:'update',version:result.version};
  if(result?.status==='throttled')return {state:'throttled'};
  if(result?.status==='no_update'||result?.status==='update_available')return {state:'latest'};
  throw Error('Unknown browser update status');
 }
 const response=await request(pilotOrigin+'/v1/widget-version',{
  credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(6000)
 });
 if(response.status===404||response.status===503)return {state:'pilot-unavailable'};
 if(!response.ok)throw Error('Widget catalog unavailable');
 const {version}=await response.json();
 return isNewer(version,installed)?{state:'pilot-update',version}:{state:'pilot-latest'};
}

export async function showCallWindow(browser,{focusExisting=false}={}){
 const {callWindowId}=await browser.storage.session.get('callWindowId');
 if(Number.isInteger(callWindowId)){
  const existing=await browser.windows.get(callWindowId).catch(()=>null);
  if(existing){
   if(focusExisting||existing.state==='minimized'){
    if(existing.state==='minimized')await browser.windows.update(callWindowId,{state:'normal'});
    await browser.windows.update(callWindowId,{focused:true});
   }
   return;
  }
 }
 const created=await browser.windows.create({
  url:browser.runtime.getURL('popup.html#call-window'),
  type:'popup',width:460,height:580,focused:true
 });
 if(!Number.isInteger(created?.id))throw Error('Call window not created');
 await browser.storage.session.set({callWindowId:created.id});
}

export function clientDisplayFields(client){
 return [
  ['Имя',client.name],['ID в CRM',client.crmId],['Организация',client.company],
  ['Менеджер',client.manager],['Комментарий',client.note]
 ].filter(([,value])=>typeof value==='string'&&value.trim());
}
