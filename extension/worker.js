import {appendCall,connectionProblem,showCallWindow} from './widget.mjs';
let socket,connecting=false,epoch=0,queue=Promise.resolve();
const enqueue=fn=>{queue=queue.catch(()=>{}).then(fn);return queue;};
async function connect(){
 if(connecting||socket&&socket.readyState<2)return;connecting=true;const generation=epoch;
 try{
 const {token,address}=await chrome.storage.local.get(['token','address']);
 if(generation!==epoch||!token||!address)return;
 if(generation!==epoch)return;
 const ws=new WebSocket(address);socket=ws;let heartbeat,opened=false,ready=false;
 const deadline=setTimeout(()=>ws.close(),15000);
 ws.addEventListener('open',()=>{opened=true;});
 ws.onopen=()=>{if(socket!==ws||generation!==epoch){ws.close();return;}ws.send(token);heartbeat=setInterval(()=>{if(ws.readyState===1)ws.send('ping');},15000);};
 ws.onmessage=e=>enqueue(async()=>{
 if(socket!==ws||generation!==epoch)return;
 let m;try{m=JSON.parse(e.data);}catch{return;}
 if(m.type==='ready'){ready=true;clearTimeout(deadline);await chrome.storage.session.set({connected:true,connectionProblem:''});return;}
 if(m.type!=='call'||!Array.isArray(m.clients))return;
 const {calls=[]}=await chrome.storage.session.get('calls');const next=appendCall(calls,m);
 if(next===calls||socket!==ws||generation!==epoch)return;
 await chrome.storage.session.set({calls:next});if(generation!==epoch)return;
 if(/^test:[a-f0-9-]{36}$/.test(m.id)&&socket===ws&&ws.readyState===1)ws.send('received:'+m.id);
 await chrome.action.setBadgeText({text:'!'});
 if(generation!==epoch)return;
 try { await showCallWindow(chrome); }
 catch {
  if(generation!==epoch)return;
  await chrome.notifications.create(m.id,{type:'basic',iconUrl:'icon.png',title:(m.source||'Телефон')+': '+(m.clients[0]?.name||m.name||'Неизвестный абонент'),message:[m.phone||'Номер скрыт',...m.clients.map(c=>[c.company,c.manager,c.note].filter(Boolean).join(' · '))].join('\n').slice(0,500)});
 }
 });
 ws.onclose=e=>{
 clearTimeout(deadline);clearInterval(heartbeat);
 if(socket!==ws)return;
 socket=null;
 enqueue(()=>generation===epoch&&!socket?chrome.storage.session.set({connected:false,connectionProblem:connectionProblem({opened,ready,code:e.code,reason:e.reason})}):undefined);
 };
 }catch{if(generation===epoch)await chrome.storage.session.set({connected:false,connectionProblem:'transport'});}
 finally{connecting=false;if(generation!==epoch)connect();}
}
async function clearNotifications(){const active=await chrome.notifications.getAll();await Promise.all(Object.keys(active).map(id=>chrome.notifications.clear(id)));}
chrome.notifications.onClicked.addListener(id=>{
 chrome.notifications.clear(id).catch(()=>{});
 enqueue(()=>showCallWindow(chrome,{focusExisting:true})).catch(async()=>{
  try{await chrome.action.openPopup();}catch{await chrome.tabs.create({url:chrome.runtime.getURL('popup.html')});}
 }).catch(()=>{});
});
chrome.alarms.onAlarm.addListener(connect);chrome.runtime.onStartup.addListener(connect);
chrome.runtime.onInstalled.addListener(()=>{chrome.alarms.create('reconnect',{periodInMinutes:0.5});connect();});
chrome.storage.onChanged.addListener((c,a)=>{if(a==='local'&&(c.token||c.address)){epoch++;if(socket)socket.close();socket=null;enqueue(async()=>{const {callWindowId}=await chrome.storage.session.get('callWindowId');if(Number.isInteger(callWindowId))await chrome.windows.remove(callWindowId).catch(()=>{});await chrome.storage.session.clear();await chrome.action.setBadgeText({text:''});connect();await clearNotifications();});}});
chrome.alarms.create('reconnect',{periodInMinutes:0.5});connect();
chrome.runtime.onMessage.addListener((message,sender,reply)=>{
 if(sender.id!==chrome.runtime.id)return;
 if(message?.type==='retry-connection'){
  connect();
  reply({ok:true});
 }
 if(message?.type==='open-call-window'){
  enqueue(()=>showCallWindow(chrome,{focusExisting:true})).then(()=>reply({ok:true}),()=>reply({ok:false}));
  return true;
 }
});
