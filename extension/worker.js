import {appendCall,connectionProblem,showCallWindow} from './widget.mjs';
import {reconcileUnread,markPeerRead} from './chat-read.mjs';
let socket,connecting=false,epoch=0,queue=Promise.resolve(),authenticatedSocket=null;
const pendingChat=new Map();
function finishChat(id,result){
 const pending=pendingChat.get(id);if(!pending)return;
 pendingChat.delete(id);clearTimeout(pending.timer);pending.reply(result);
}
function failChat(ws){for(const [id,p] of pendingChat)if(p.ws===ws)finishChat(id,{ok:false,error:'Отправка не подтверждена шлюзом. Проверьте историю перед повтором.'});}
const enqueue=fn=>{queue=queue.catch(()=>{}).then(fn);return queue;};
async function openChatWindow(){
 const {chatWindowId}=await chrome.storage.session.get('chatWindowId');
 if(Number.isInteger(chatWindowId)){
  const existing=await chrome.windows.get(chatWindowId).catch(()=>null);
  if(existing){if(existing.state==='minimized')await chrome.windows.update(chatWindowId,{state:'normal'});await chrome.windows.update(chatWindowId,{focused:true});return;}
 }
 const created=await chrome.windows.create({url:chrome.runtime.getURL('popup.html#chat-window'),type:'popup',width:720,height:760,focused:true});
 if(Number.isInteger(created.id))await chrome.storage.session.set({chatWindowId:created.id});
}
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
 if(m.type==='ready'){ready=true;authenticatedSocket=ws;clearTimeout(deadline);await chrome.storage.session.set({connected:true,connectionProblem:'',clientFields:Array.isArray(m.fields)?m.fields:null});return;}
 if(ready&&m.type==='chat-history'&&Array.isArray(m.messages)&&Array.isArray(m.peers)){
  const {chatReadState}=await chrome.storage.local.get('chatReadState');
  if(socket!==ws||generation!==epoch)return;
  const state=reconcileUnread(chatReadState,m.messages,m.self);
  await chrome.storage.local.set({chatReadState:state});
  await chrome.storage.session.set({chatMessages:m.messages,chatPeers:m.peers,chatSelf:m.self,chatUnread:state.unread,chatError:''});return;
 }
 if(ready&&m.type==='chat-message'&&m.message){
  const {chatMessages=[]}=await chrome.storage.session.get('chatMessages');
  if(chatMessages.some(x=>x.id===m.message.id))return;
  const {chatSelf}=await chrome.storage.session.get('chatSelf');
  if(socket!==ws||generation!==epoch)return;
  const {chatReadState}=await chrome.storage.local.get('chatReadState');
  if(socket!==ws||generation!==epoch)return;
  const nextMessages=[...chatMessages,m.message].slice(-100);
  const state=reconcileUnread(chatReadState,nextMessages,chatSelf);
  await chrome.storage.local.set({chatReadState:state});
  await chrome.storage.session.set({chatMessages:nextMessages,chatUnread:state.unread,chatError:''});
  if(m.message.to===chatSelf&&generation===epoch){
   await chrome.notifications.create('chat:'+m.message.id,{type:'basic',iconUrl:'icon.png',title:'Call Bridge · Новое сообщение',message:'Откройте виджет, чтобы прочитать сообщение коллеги.'}).catch(()=>{});
  }
  return;
 }
 if(ready&&m.type==='chat-accepted'){if(pendingChat.get(m.requestId)?.ws===ws)finishChat(m.requestId,{ok:true,id:m.id});return;}
 if(ready&&m.type==='chat-error'){
  const error=String(m.error||'Ошибка отправки');
  if(pendingChat.get(m.requestId)?.ws===ws)finishChat(m.requestId,{ok:false,error});
  await chrome.storage.session.set({chatError:error});return;
 }
 if(ready&&m.type==='client-fields'&&Array.isArray(m.fields)){await chrome.storage.session.set({clientFields:m.fields});return;}
 if(!ready||m.type!=='call'||!Array.isArray(m.clients))return;
 const {calls=[]}=await chrome.storage.session.get('calls');const next=appendCall(calls,m);
 if(next===calls||socket!==ws||generation!==epoch)return;
 await chrome.storage.session.set({calls:next});if(generation!==epoch)return;
 if(/^test:[a-f0-9-]{36}$/.test(m.id)&&socket===ws&&ws.readyState===1)ws.send('received:'+m.id);
 await chrome.action.setBadgeText({text:'!'});
 if(generation!==epoch)return;
 try { await showCallWindow(chrome); }
 catch {
  if(generation!==epoch)return;
  await chrome.notifications.create(m.id,{type:'basic',iconUrl:'icon.png',title:'Входящий звонок',message:'Откройте виджет Call Bridge, чтобы посмотреть данные.'});
 }
 });
 ws.onclose=e=>{
 clearTimeout(deadline);clearInterval(heartbeat);
 failChat(ws);if(authenticatedSocket===ws)authenticatedSocket=null;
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
 if(id.startsWith('chat:')){
  enqueue(openChatWindow).catch(()=>{});
  return;
 }
 enqueue(()=>showCallWindow(chrome,{focusExisting:true})).catch(async()=>{
  try{await chrome.action.openPopup();}catch{await chrome.tabs.create({url:chrome.runtime.getURL('popup.html')});}
 }).catch(()=>{});
});
chrome.alarms.onAlarm.addListener(connect);chrome.runtime.onStartup.addListener(connect);
chrome.runtime.onInstalled.addListener(()=>{chrome.alarms.create('reconnect',{periodInMinutes:0.5});connect();});
chrome.storage.onChanged.addListener((c,a)=>{if(a==='local'&&(c.token||c.address)){epoch++;if(socket)socket.close();socket=null;enqueue(async()=>{const {callWindowId,chatWindowId}=await chrome.storage.session.get(['callWindowId','chatWindowId']);for(const id of [callWindowId,chatWindowId])if(Number.isInteger(id))await chrome.windows.remove(id).catch(()=>{});await chrome.storage.session.clear();await chrome.storage.local.remove('chatReadState');await chrome.action.setBadgeText({text:''});connect();await clearNotifications();});}});
chrome.alarms.create('reconnect',{periodInMinutes:0.5});connect();
chrome.runtime.onMessage.addListener((message,sender,reply)=>{
 if(sender.id!==chrome.runtime.id)return;
 if(message?.type==='open-chat-window'){
  enqueue(openChatWindow).then(()=>reply({ok:true}),()=>reply({ok:false}));return true;
 }
 if(message?.type==='chat-read'){
  enqueue(async()=>{
   if(typeof message.peer!=='string')return;
   if(!Array.isArray(message.ids))return;
   const {chatReadState}=await chrome.storage.local.get('chatReadState');
   if(!chatReadState)return;
   const next=markPeerRead(chatReadState,message.peer,message.ids);
   if(next.unread.length!==chatReadState.unread.length){
    await chrome.storage.local.set({chatReadState:next});
    await chrome.storage.session.set({chatUnread:next.unread});
    const remaining=new Set(next.unread.map(m=>m.id));
    await Promise.all(chatReadState.unread.filter(m=>!remaining.has(m.id)).map(m=>chrome.notifications.clear('chat:'+m.id).catch(()=>{})));
   }
  }).then(()=>reply({ok:true}),()=>reply({ok:false}));return true;
 }
 if(message?.type==='chat-send'){
  const {to,text}=message;
  if(socket?.readyState!==1||authenticatedSocket!==socket){reply({ok:false,error:'Шлюз не подключён'});return;}
  if(typeof to!=='string'||typeof text!=='string'||!text.trim()||text.length>2000){reply({ok:false,error:'Проверьте текст сообщения'});return;}
  const ws=socket,requestId=crypto.randomUUID();
  const timer=setTimeout(()=>finishChat(requestId,{ok:false,error:'Отправка не подтверждена. Проверьте историю перед повтором.'}),12000);
  pendingChat.set(requestId,{ws,timer,reply});
  try{ws.send(JSON.stringify({type:'chat-send',to,text,requestId}));}catch{finishChat(requestId,{ok:false,error:'Соединение прервано'});}
  return true;
 }
 if(message?.type==='retry-connection'){
  connect();
  reply({ok:true});
 }
 if(message?.type==='open-call-window'){
  enqueue(()=>showCallWindow(chrome,{focusExisting:true})).then(()=>reply({ok:true}),()=>reply({ok:false}));
  return true;
 }
});
