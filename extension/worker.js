import {appendCall,connectionProblem,showCallWindow} from './widget.mjs';
import {reconcileUnread,markPeerRead} from './chat-read.mjs';
let socket,connecting=false,epoch=0,queue=Promise.resolve(),authenticatedSocket=null;
const pendingChat=new Map();
function sendReceipts(ws,ids,read){
 if(!ids.length||ws!==socket||ws!==authenticatedSocket||ws?.readyState!==1)return;
 try{ws.send(JSON.stringify({type:'chat-receipt',ids,read}));}catch{}
}
function confirmIncoming(ws,messages,self,state){
 const read=new Set(state.read);
 const incoming=messages.filter(m=>(m.group?m.from!==self:m.to===self)&&!m.readAt);
 sendReceipts(ws,incoming.filter(m=>read.has(m.id)).map(m=>m.id),true);
 sendReceipts(ws,incoming.filter(m=>!m.deliveredAt&&!read.has(m.id)).map(m=>m.id),false);
}
function finishChat(id,result){
 const pending=pendingChat.get(id);if(!pending)return;
 pendingChat.delete(id);clearTimeout(pending.timer);pending.reply(result);
}
function failChat(ws){for(const [id,p] of pendingChat)if(p.ws===ws)finishChat(id,{ok:false,error:'Отправка не подтверждена шлюзом. Проверьте историю перед повтором.'});}
function requestChat(message,reply,timeout,timeoutError,metadata={}){
 const ws=socket,requestId=crypto.randomUUID();
 const timer=setTimeout(()=>finishChat(requestId,{ok:false,error:timeoutError}),timeout);
 pendingChat.set(requestId,{ws,timer,reply,...metadata});
 try{ws.send(JSON.stringify({...message,requestId}));}catch{finishChat(requestId,{ok:false,error:'Соединение прервано'});}
 return true;
}
const enqueue=fn=>{queue=queue.catch(()=>{}).then(fn);return queue;};
async function evaluateReminders(){
 const {chatTasks,chatSelf,chatScope}=await chrome.storage.session.get(['chatTasks','chatSelf','chatScope']);
 if(!Array.isArray(chatTasks)||!chatSelf||!chatScope||socket!==authenticatedSocket)return;
 const generation=epoch,scope=JSON.stringify([chatScope,chatSelf]);
 const {taskReminderState}=await chrome.storage.local.get('taskReminderState');
 const taskIds=new Set(chatTasks.map(task=>task.id));
 const sent=new Set(taskReminderState?.scope===scope?taskReminderState.sent.filter(id=>taskIds.has(id)):[]);
 const eligible=chatTasks.filter(task=>task.to===chatSelf&&task.status!=='done'&&task.remind&&Number.isSafeInteger(task.dueAt));
 for(const task of eligible){
  if(generation!==epoch||socket!==authenticatedSocket)return;
  if(task.dueAt>Date.now()||sent.has(task.id))continue;
  try{
   await chrome.notifications.create('chat:reminder:'+task.id,{type:'basic',iconUrl:'icon.png',title:'Call Bridge · Напоминание',message:'Откройте поручения. Срок одного из ваших поручений наступил.'});
   sent.add(task.id);
  }catch{}
 }
 if(generation!==epoch)return;
 if(sent.size)await chrome.storage.local.set({taskReminderState:{scope,sent:[...sent]}});
 const next=eligible.filter(task=>!sent.has(task.id)&&task.dueAt>Date.now())
  .reduce((earliest,task)=>Math.min(earliest,task.dueAt),Infinity);
 if(Number.isFinite(next))chrome.alarms.create('task-reminder',{when:next});
}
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
 if(m.type==='ready'){ready=true;authenticatedSocket=ws;clearTimeout(deadline);await chrome.storage.session.set({connected:true,connectionProblem:'',clientFields:Array.isArray(m.fields)?m.fields:null,callStates:[]});return;}
 if(ready&&m.type==='channel-notifications'){
  const previous=(await chrome.storage.session.get('externalChannels')).externalChannels;
  if(socket!==ws||generation!==epoch)return;
  const next=m.channels??null;
  await chrome.storage.session.set({externalChannels:next});
  for(const [id,name] of [['max','MAX'],['vk','VK']]){
   const count=next?.[id]??0;
   if(!count){
    await chrome.notifications.clear('channel:'+id).catch(()=>{});
   }else if(!m.initial&&count>(previous?.[id]??0)){
    await chrome.notifications.create('channel:'+id,{
     type:'basic',iconUrl:'icon.png',title:'Call Bridge · '+name,message:'На рабочем телефоне появились уведомления.'
    }).catch(()=>{});
   }
  }
  return;
 }
 if(ready&&m.type==='call-states'&&Array.isArray(m.calls)){
  await chrome.storage.session.set({callStates:m.calls.slice(-40)});
  return;
 }
 if(ready&&m.type==='call-state'&&m.call&&typeof m.call.id==='string'){
  const {callStates=[]}=await chrome.storage.session.get('callStates');
  if(socket!==ws||generation!==epoch)return;
  await chrome.storage.session.set({callStates:[...callStates.filter(call=>call.id!==m.call.id),m.call].slice(-40)});
  return;
 }
 if(ready&&m.type==='chat-history'&&Array.isArray(m.messages)&&Array.isArray(m.peers)){
  const {chatReadState}=await chrome.storage.local.get('chatReadState');
  if(socket!==ws||generation!==epoch)return;
  const scope=m.scope??'legacy';
  const previous=chatReadState?.scope===scope||chatReadState?.scope===undefined?chatReadState:null;
  const state={...reconcileUnread(previous,m.messages,m.self,m.peers,m.unread),scope};
  await chrome.storage.local.set({chatReadState:state});
  await chrome.storage.session.set({chatMessages:m.messages,chatPeers:m.peers,chatSelf:m.self,chatScope:scope,chatUnread:state.unread,chatError:'',chatRevision:crypto.randomUUID(),chatPaging:typeof m.scope==='string',chatGroups:m.groups===true,chatTasks:Array.isArray(m.tasks)?m.tasks:null,chatNote:m.notes??null,chatTemplates:m.templates??null,chatWorkflows:m.workflows===true,chatCards:m.cards===true,chatReceipts:[]});
  await evaluateReminders();
  confirmIncoming(ws,m.messages,m.self,state);
  if(Array.isArray(m.unread)){
   const recent=new Set(m.messages.map(message=>message.id));
   const read=new Set(state.read);
   const awaiting=m.unread.filter(item=>read.has(item?.id)&&!recent.has(item.id)).map(item=>item.id);
   for(let start=0;start<awaiting.length;start+=100)sendReceipts(ws,awaiting.slice(start,start+100),true);
  }
  return;
 }
 if(ready&&m.type==='chat-message'&&m.message){
  const {chatMessages=[]}=await chrome.storage.session.get('chatMessages');
  if(chatMessages.some(x=>x.id===m.message.id))return;
  const {chatSelf,chatPeers=[]}=await chrome.storage.session.get(['chatSelf','chatPeers']);
  if(socket!==ws||generation!==epoch)return;
  const peer=m.message.group||m.message.from===chatSelf?m.message.to:m.message.from;
  if(!chatPeers.some(p=>p.id===peer))return;
  const {chatReadState}=await chrome.storage.local.get('chatReadState');
  if(socket!==ws||generation!==epoch)return;
  const nextMessages=[...chatMessages,m.message].slice(-100);
  const state={...reconcileUnread(chatReadState,nextMessages,chatSelf),scope:chatReadState?.scope};
  await chrome.storage.local.set({chatReadState:state});
  await chrome.storage.session.set({chatMessages:nextMessages,chatUnread:state.unread,chatError:''});
  confirmIncoming(ws,[m.message],chatSelf,state);
  if(m.message.from!==chatSelf&&generation===epoch){
   await chrome.notifications.create('chat:'+m.message.id,{type:'basic',iconUrl:'icon.png',title:'Call Bridge · Новое сообщение',message:'Откройте виджет, чтобы прочитать сообщение коллеги.'}).catch(()=>{});
  }
  return;
 }
 if(ready&&m.type==='chat-page'&&Array.isArray(m.messages)){
  const pending=pendingChat.get(m.requestId);
  if(pending?.ws!==ws||!pending.peer)return;
  const {chatSelf,chatRevision}=await chrome.storage.session.get(['chatSelf','chatRevision']);
  const {chatReadState}=await chrome.storage.local.get('chatReadState');
  if(socket!==ws||generation!==epoch||chatRevision!==pending.revision){
   finishChat(m.requestId,{ok:false,error:'Диалог обновился'});
   return;
  }
  const state={...reconcileUnread(chatReadState,m.messages,chatSelf),scope:chatReadState?.scope};
  await chrome.storage.local.set({chatReadState:state});
  await chrome.storage.session.set({chatUnread:state.unread});
  confirmIncoming(ws,m.messages,chatSelf,state);
  finishChat(m.requestId,{ok:true,messages:m.messages,before:m.before});
  return;
 }
 if(ready&&m.type==='chat-receipts'&&Array.isArray(m.receipts)){
  const {chatMessages=[]}=await chrome.storage.session.get('chatMessages');
  if(socket!==ws||generation!==epoch)return;
  const receipts=new Map(m.receipts.map(receipt=>[receipt.id,receipt]));
  await chrome.storage.session.set({chatMessages:chatMessages.map(message=>({...message,...receipts.get(message.id)})),chatReceipts:m.receipts});
  return;
 }
 if(ready&&m.type==='chat-task'&&m.task){
  const {chatTasks,chatSelf}=await chrome.storage.session.get(['chatTasks','chatSelf']);
  if(socket!==ws||generation!==epoch||!Array.isArray(chatTasks)||![m.task.to,m.task.from].includes(chatSelf))return;
  const existing=chatTasks.find(task=>task.id===m.task.id);
  if(existing&&existing.revision>=m.task.revision)return;
  await chrome.storage.session.set({chatTasks:[...chatTasks.filter(task=>task.id!==m.task.id),m.task]});
  await evaluateReminders();
  if(!existing&&!m.recurringOccurrence&&m.task.to===chatSelf&&m.task.from!==chatSelf){
   await chrome.notifications.create('chat:task:'+m.task.id,{type:'basic',iconUrl:'icon.png',title:'Call Bridge · Новое поручение',message:'Откройте раздел «Поручения» в мессенджере.'}).catch(()=>{});
  }
  return;
 }
 if(ready&&m.type==='chat-repeat-stopped'){
  const {chatTasks}=await chrome.storage.session.get('chatTasks');
  if(Array.isArray(chatTasks)&&socket===ws&&generation===epoch){
   await chrome.storage.session.set({chatTasks:chatTasks.map(task=>task.seriesId===m.id?{...task,repeatActive:false}:task)});
  }
  return;
 }
 if(ready&&m.type==='chat-workspace-result'&&pendingChat.get(m.requestId)?.ws===ws){
  if(Array.isArray(m.templates))await chrome.storage.session.set({chatTemplates:m.templates});
  finishChat(m.requestId,{ok:true,outcome:m.outcome});
  return;
 }
 if(ready&&m.type==='chat-note-saved'&&pendingChat.get(m.requestId)?.ws===ws){
  await chrome.storage.session.set({chatNote:m.note});
  finishChat(m.requestId,{ok:true,note:m.note});
  return;
 }
 if(ready&&m.type==='call-command-queued'){
  if(pendingChat.get(m.requestId)?.ws===ws)finishChat(m.requestId,{ok:true});
  return;
 }
 if(ready&&(m.type==='chat-accepted'||m.type==='chat-group-saved'||m.type==='chat-task-saved')){if(pendingChat.get(m.requestId)?.ws===ws)finishChat(m.requestId,{ok:true,id:m.id});return;}
 if(ready&&m.type==='chat-error'){
  const error=String(m.error||'Ошибка отправки');
  if(pendingChat.get(m.requestId)?.ws===ws){finishChat(m.requestId,{ok:false,error});return;}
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
 enqueue(async()=>{
  if(generation!==epoch||socket)return;
  await chrome.storage.session.set({connected:false,connectionProblem:connectionProblem({opened,ready,code:e.code,reason:e.reason}),chatRevision:null,chatGroups:false,chatCards:false,chatTasks:null,chatNote:null,chatTemplates:null,chatWorkflows:false,externalChannels:null,callStates:[],chatMessages:[],chatPeers:[],chatReceipts:[],chatUnread:[],chatError:''});
 });
 };
 }catch{if(generation===epoch)await chrome.storage.session.set({connected:false,connectionProblem:'transport'});}
 finally{connecting=false;if(generation!==epoch)connect();}
}
async function clearNotifications(){const active=await chrome.notifications.getAll();await Promise.all(Object.keys(active).map(id=>chrome.notifications.clear(id)));}
chrome.notifications.onClicked.addListener(id=>{
 chrome.notifications.clear(id).catch(()=>{});
 if(id==='channel:max'||id==='channel:vk'){
  chrome.tabs.create({url:id==='channel:max'?'https://web.max.ru/':'https://vk.ru/im'}).catch(()=>{});
  return;
 }
 if(id.startsWith('chat:')){
  enqueue(async()=>{
   if(id.startsWith('chat:reminder:')||id.startsWith('chat:task:'))await chrome.storage.session.set({chatPanelRequest:{id:crypto.randomUUID(),panel:'tasks'}});
   await openChatWindow();
  }).catch(()=>{});
  return;
 }
 enqueue(()=>showCallWindow(chrome,{focusExisting:true})).catch(async()=>{
  try{await chrome.action.openPopup();}catch{await chrome.tabs.create({url:chrome.runtime.getURL('popup.html')});}
 }).catch(()=>{});
});
chrome.alarms.onAlarm.addListener(alarm=>{connect();if(alarm?.name==='reconnect'||alarm?.name==='task-reminder')enqueue(evaluateReminders).catch(()=>{});});chrome.runtime.onStartup.addListener(connect);
chrome.runtime.onInstalled.addListener(()=>{chrome.alarms.create('reconnect',{periodInMinutes:0.5});connect();});
chrome.storage.onChanged.addListener((c,a)=>{if(a==='local'&&(c.token||c.address)){epoch++;if(socket)socket.close();socket=null;enqueue(async()=>{const {callWindowId,chatWindowId}=await chrome.storage.session.get(['callWindowId','chatWindowId']);for(const id of [callWindowId,chatWindowId])if(Number.isInteger(id))await chrome.windows.remove(id).catch(()=>{});await chrome.storage.session.clear();await chrome.storage.local.remove(['chatReadState','taskReminderState']);await chrome.action.setBadgeText({text:''});connect();await clearNotifications();});}});
chrome.alarms.create('reconnect',{periodInMinutes:0.5});connect();
chrome.runtime.onMessage.addListener((message,sender,reply)=>{
 if(sender.id!==chrome.runtime.id)return;
 if(message?.type==='open-chat-window'){
  enqueue(async()=>{
   if(message.panel==='tasks'||message.panel==='notes')await chrome.storage.session.set({chatPanelRequest:{id:crypto.randomUUID(),panel:message.panel}});
   await openChatWindow();
  }).then(()=>reply({ok:true}),()=>reply({ok:false}));return true;
 }
 if(message?.type==='chat-read'){
  const generation=epoch;
  enqueue(async()=>{
   if(generation!==epoch||typeof message.peer!=='string'||!Array.isArray(message.ids)||message.ids.length>100)return;
   const {chatRevision}=await chrome.storage.session.get('chatRevision');
   const {chatReadState}=await chrome.storage.local.get('chatReadState');
   if(!chatReadState||generation!==epoch||message.revision!==chatRevision)return;
   const next={...markPeerRead(chatReadState,message.peer,message.ids),scope:chatReadState.scope};
   if(next.unread.length!==chatReadState.unread.length){
    await chrome.storage.local.set({chatReadState:next});
    await chrome.storage.session.set({chatUnread:next.unread});
    const remaining=new Set(next.unread.map(m=>m.id));
    const marked=chatReadState.unread.filter(m=>!remaining.has(m.id));
    if(generation===epoch)sendReceipts(socket,marked.map(m=>m.id),true);
    await Promise.all(marked.map(m=>chrome.notifications.clear('chat:'+m.id).catch(()=>{})));
   }
  }).then(()=>reply({ok:true}),()=>reply({ok:false}));return true;
 }
 if(message?.type==='chat-page'){
  const {peer,before,revision}=message;
  if(socket?.readyState!==1||authenticatedSocket!==socket){reply({ok:false,error:'Шлюз не подключён'});return;}
  if(typeof peer!=='string'||typeof revision!=='string'||(before!==undefined&&typeof before!=='string')){reply({ok:false,error:'Диалог недоступен'});return;}
  return requestChat({type:'chat-page',peer,before},reply,8000,'Шлюз не ответил на запрос истории',{peer,revision});
 }
 if(message?.type==='chat-group-save'){
  if(socket?.readyState!==1||authenticatedSocket!==socket){reply({ok:false,error:'Шлюз не подключён'});return;}
  const {id,name,members,submissionId}=message;
  if(typeof name!=='string'||name.length>80||!Array.isArray(members)||members.length>25||(id!==undefined&&typeof id!=='string')){reply({ok:false,error:'Проверьте название и список коллег'});return;}
  return requestChat({type:'chat-group-save',id,name,members,submissionId},reply,8000,'Шлюз не подтвердил сохранение группы. Проверьте список групп перед повтором.');
 }
 if(message?.type==='call-command'||message?.type==='chat-note-save'){
  if(socket?.readyState!==1||authenticatedSocket!==socket){reply({ok:false,error:'Шлюз не подключён'});return;}
  return requestChat(message,reply,6000,'Шлюз не подтвердил запрос');
 }
 if(['chat-task-create','chat-task-update','chat-task-stop-repeat','chat-template-change','call-outcome-read','call-outcome-save','call-schedule-callback'].includes(message?.type)){
  if(socket?.readyState!==1||authenticatedSocket!==socket){reply({ok:false,error:'Шлюз не подключён'});return;}
  return requestChat(message,reply,8000,'Шлюз не подтвердил сохранение поручения');
 }
 if(message?.type==='chat-send'){
  const {to,text,card,submissionId}=message;
  if(socket?.readyState!==1||authenticatedSocket!==socket){reply({ok:false,error:'Шлюз не подключён'});return;}
  if(typeof to!=='string'||typeof text!=='string'||!text.trim()||text.length>2000){reply({ok:false,error:'Проверьте текст сообщения'});return;}
  return requestChat({type:'chat-send',to,text,card,submissionId},reply,12000,'Отправка не подтверждена. Проверьте историю перед повтором.');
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

