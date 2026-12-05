import {advertise} from './advertise.mjs';
import {discoveryRecord} from './discovery.mjs';
import {deviceActivation} from './device-activation.mjs';
import {setupStatus} from './setup.mjs';
import {createTransport} from './transport.mjs';
import {randomUUID,createHash} from 'node:crypto';
import {readFileSync,existsSync} from 'node:fs';
import {WebSocketServer,WebSocket} from 'ws';
import {callControl,validCallStates} from './call-control.mjs';
import {clientDirectory} from './clients.mjs';
import {bitrix24Connection,bitrix24Fields} from './bitrix24.mjs';
import {activate,loadAuthority,saveActivation,clearActivation,accountUrl} from './activation.mjs';
import {createLicenseClient} from './license-client.mjs';
import {pairingStore} from './pairing.mjs';
import {cleanChatText,localChatStore,MAX_CHAT_HISTORY,validateChatMessage} from './chat.mjs';
import {localFileStore,MAX_FILE_BYTES,safeFileName} from './chat-files.mjs';
import {dirname,join} from 'node:path';
import {startAdmin} from './admin.mjs';
import {authenticate,recipients,validate} from './routing.mjs';
import {onboardingReporter} from './onboarding.mjs';
let config=validate(JSON.parse(readFileSync('local-config.json','utf8')));
const storedLicense=existsSync('license-config.json')?JSON.parse(readFileSync('license-config.json','utf8')):null;
let licensing=storedLicense?createLicenseClient(storedLicense):null;
let onboarding=storedLicense?onboardingReporter(storedLicense):null;
const development=process.env.CALL_BRIDGE_UNSAFE_TEST_ONLY==='1'&&['127.0.0.1','::1'].includes(process.env.CALL_BRIDGE_BIND||'127.0.0.1');
const canDeliver=id=>licensing?licensing.valid(id):development;
const clients = clientDirectory();
try { await clients.reload(); }
catch (error) { console.warn(error.message); }
const sockets=new WebSocketServer({noServer:true,maxPayload:16384});
function chatPath(settings){
 const id=settings?.installation;
 if(typeof id!=='string'||!/^[a-f0-9-]{36}$/.test(id))return 'chat-data/unactivated/messages.json';
 return 'chat-data/'+id+'/messages.json';
}
let chatScope=chatPath(storedLicense);
const crm=bitrix24Connection(()=>licensing&&chatScope!==chatPath(null)?dirname(chatScope):null);
const clientFields=()=>crm.status().enabled?[...clients.fields(),...bitrix24Fields]:clients.fields();
let chat=localChatStore(chatScope);
let files=localFileStore(join(dirname(chatPath(storedLicense)),'files'));
await chat.load().catch(()=>console.warn('Local chat history unavailable; call delivery remains active'));
let attachmentRecovery;
const seen=new Map();
const phonePresence=new Map();
const testAcks=new WeakMap();
const fileTransfers=new Set();
const MAX_CONCURRENT_TRANSFERS=4;

function enabledSeats(){return config.workstations.filter(w=>w.enabled!==false);}
function enabledSeat(id){return config.workstations.some(w=>w.id===id&&w.enabled!==false);}
function chatPeers(){return enabledSeats().map(({id,name})=>({id,name:name||id}));}
function isGroup(id){return typeof id==='string'&&id.startsWith('group:');}
function chatAuthorized(client){
 return client.readyState===WebSocket.OPEN&&client.workstation&&authenticate(config.workstations,client.deviceToken)?.id===client.workstation&&canDeliver(client.workstation);
}
function callSeatAllowed(seat,phone){
 return chatAuthorized(seat)&&recipients(config,phone).includes(seat.workstation);
}
const liveCalls=callControl({
 phoneAllowed:phone=>authenticate(config.phones,phone.token)?.id===phone.id,
 seatAllowed:callSeatAllowed,
 publish(phone,call){
  for(const seat of sockets.clients)if(callSeatAllowed(seat,phone))sendChat(seat,{type:'call-state',call});
 }
});
const channelReports=new Map();
const channelExpiry=45*60*1000;
function publishChannels(){
 const cutoff=Date.now()-channelExpiry;
 for(const [id,report] of channelReports){
  if(report.time<=cutoff||authenticate(config.phones,report.token)?.id!==id)channelReports.delete(id);
 }
 for(const seat of sockets.clients){
  if(!chatAuthorized(seat))continue;
  const previous=seat.channelState;
  let next=null;
  for(const [id,{channels}] of channelReports){
   if(!recipients(config,id).includes(seat.workstation))continue;
   next??={max:0,vk:0};
   next.max=Math.min(99,next.max+channels.max);
   next.vk=Math.min(99,next.vk+channels.vk);
  }
  if(JSON.stringify(previous??null)===JSON.stringify(next))continue;
  seat.channelState=next;
  sendChat(seat,{type:'channel-notifications',channels:next,initial:previous===undefined});
 }
}
const channelTimer=setInterval(publishChannels,30000);
channelTimer.unref();
const callExpiry=setInterval(()=>liveCalls.sweep(),1000);
callExpiry.unref();

function publicTask({callback,callbackRevision,callbackHash,...task}){return task;}
function sendTask(task,recurringOccurrence=false){
 for(const target of sockets.clients)if(target.workstation===task.from||target.workstation===task.to){
  sendChat(target,{type:'chat-task',task:publicTask(task),recurringOccurrence});
 }
}
let advancingTasks=false;
async function advanceTasks(){
 if(advancingTasks||!licensing&&!development)return;
 advancingTasks=true;
 const history=chat;
 try{
  const generated=await history.advanceTasks(Date.now(),seat=>history===chat&&enabledSeat(seat));
  if(history!==chat)return;
  for(const task of generated)sendTask({...task,repeatActive:true},true);
 }catch{}finally{advancingTasks=false;}
}
const taskClock=setInterval(advanceTasks,15000);
taskClock.unref();

function sendChat(client,payload){
 if(chatAuthorized(client))
  client.send(JSON.stringify(payload));
}
function publishChat(history,message){
 if(history!==chat)return;
 for(const target of sockets.clients){
  if(!chatAuthorized(target))continue;
  const seat=target.workstation;
  if(!message.group&&seat!==message.from&&seat!==message.to)continue;
  const visible=history.view(message,seat);
  if(visible)sendChat(target,{type:'chat-message',message:visible});
 }
}
async function chatHistory(client){
 const history=chat;
 const revision=history.groupRevision();
 let messages=[],unread,error=false;
 try{({messages,unread}=await history.snapshot(client.workstation,config.workstations));}
 catch{error=true;}
 if(history!==chat||revision!==history.groupRevision())return;
 const allowed=new Set(chatPeers().map(w=>w.id));
 messages=messages.filter(m=>m.group||allowed.has(m.from)&&allowed.has(m.to));
 const peers=[...chatPeers().filter(w=>w.id!==client.workstation),...history.groupsFor(client.workstation,config.workstations)];
 const visiblePeers=new Set(peers.map(peer=>peer.id));
 sendChat(client,{type:'chat-history',peers,messages,unread:unread?.filter(item=>visiblePeers.has(item.from)),self:client.workstation,scope:chatScope,groups:true,tasks:history.tasksFor(client.workstation).map(publicTask),workflows:true,notes:history.noteFor(client.workstation),templates:history.templatesFor(client.workstation),cards:true});
 if(error)sendChat(client,{type:'chat-error',error:'Локальная история чата недоступна'});
}
async function chatMessage(client,raw){
 let data;try{data=JSON.parse(raw);}catch{return;}
 if(!data||!chatAuthorized(client))return;
 const requestId=typeof data.requestId==='string'&&/^[a-f0-9-]{36}$/.test(data.requestId)?data.requestId:undefined;
 const reject=error=>sendChat(client,{type:'chat-error',error,requestId});
 const history=chat;
 const peerAllowed=id=>id!==client.workstation&&(isGroup(id)?history.hasGroup(id,client.workstation):enabledSeat(id));
 if(data.type==='call-command'){
  if(!requestId)return;
  if(typeof data.id!=='string'||!liveCalls.request(client,data.id,data.action,requestId)){
   reject('Действие сейчас недоступно. Проверьте состояние вызова.');
   return;
  }
  sendChat(client,{type:'call-command-queued',requestId});
  return;
 }
 if(['chat-template-change','call-outcome-read','call-outcome-save','call-schedule-callback','chat-task-stop-repeat'].includes(data.type)){
  if(!requestId)return;
  const allowed=()=>history===chat&&chatAuthorized(client);
  try{
   let result;
   if(data.type==='chat-template-change')result={templates:await history.changeTemplate(data,client.workstation,allowed)};
   if(data.type==='call-outcome-read')result={outcome:history.outcomeFor(client.workstation,data)};
   if(data.type==='call-outcome-save')result={outcome:await history.saveOutcome(data,client.workstation,allowed)};
   if(data.type==='call-schedule-callback'){
    const {task,outcome}=await history.scheduleCallback(data,client.workstation,allowed);
    if(allowed())sendTask(task);
    result={outcome};
   }
   if(data.type==='chat-task-stop-repeat'){
    const item=await history.stopRepeat(data.id,client.workstation,allowed);
    if(allowed())for(const target of sockets.clients){
     if(target.workstation===item.from||target.workstation===item.to)sendChat(target,{type:'chat-repeat-stopped',id:item.id});
    }
   }
   if(allowed())sendChat(client,{type:'chat-workspace-result',requestId,...result});
  }catch{reject('Не удалось выполнить действие. Проверьте подключение и сохранённые данные.');}
  return;
 }
 if(data.type==='chat-note-save'){
  if(!requestId)return;
  const allowed=()=>history===chat&&chatAuthorized(client);
  try{
   const note=await history.saveNote(data,client.workstation,allowed);
   if(allowed())sendChat(client,{type:'chat-note-saved',requestId,note});
  }catch{reject('Не удалось сохранить заметку. Проверьте подключение и сохранённую версию.');}
  return;
 }
 if(data.type==='chat-task-create'||data.type==='chat-task-update'){
  if(!requestId)return;
  const authorized=()=>history===chat&&chatAuthorized(client);
  try{
   const task=data.type==='chat-task-create'?
    await history.createTask(data,client.workstation,id=>authorized()&&enabledSeat(id)):
    await history.changeTask(data,client.workstation,authorized);
   if(!authorized())return;
   sendTask(task);
   if(task.status==='done'&&task.seriesId)void advanceTasks();
   sendChat(client,{type:'chat-task-saved',requestId,id:task.id});
  }catch{reject('Не удалось сохранить поручение. Проверьте поля и текущий статус.');}
  return;
 }
 if(data.type==='chat-group-save'){
  if(!requestId)return;
  try{
   const group=await history.saveGroup(data,client.workstation,id=>history===chat&&chatAuthorized(client)&&enabledSeat(id));
   if(history!==chat)return;
   for(const target of sockets.clients)if(group.affected.has(target.workstation)&&chatAuthorized(target))await chatHistory(target);
   sendChat(client,{type:'chat-group-saved',requestId,id:group.id});
  }catch{reject('Не удалось сохранить группу. Проверьте название и список коллег.');}
  return;
 }
 if(data.type==='chat-page'){
  if(!requestId||(data.before!==undefined&&(typeof data.before!=='string'||!/^[a-f0-9-]{36}$/.test(data.before)))){reject('История диалога недоступна');return;}
  try{
   await history.load();
   if(history!==chat||!peerAllowed(data.peer)){reject('История диалога недоступна');return;}
   const revision=history.groupRevision();
   const page=await history.page(client.workstation,data.peer,data.before);
   if(history!==chat||!peerAllowed(data.peer)||isGroup(data.peer)&&revision!==history.groupRevision()){reject('История диалога обновилась');return;}
   sendChat(client,{type:'chat-page',requestId,...page});
  }catch{reject('Не удалось загрузить историю диалога');}
  return;
 }
 if(data.type==='chat-receipt'){
  if(!Array.isArray(data.ids)||!data.ids.length||data.ids.length>MAX_CHAT_HISTORY||data.ids.some(id=>typeof id!=='string'||!/^[a-f0-9-]{36}$/.test(id))||typeof data.read!=='boolean')return;
  try{
   const changed=await history.receipt(client.workstation,data.ids,data.read,(from,group)=>history===chat&&chatAuthorized(client)&&(group||peerAllowed(from)));
   if(history!==chat||!chatAuthorized(client))return;
   const bySender=new Map();
   for(const message of changed){
    const {id,from}=message;
    if(!enabledSeat(from))continue;
    const visible=history.view(message,from);
    if(!visible)continue;
    if(!bySender.has(from))bySender.set(from,[]);
    const {deliveredAt,readAt,deliveredCount,readCount}=visible;
    bySender.get(from).push({id,deliveredAt,readAt,deliveredCount,readCount});
   }
   for(const target of sockets.clients){
    const receipts=bySender.get(target.workstation);
    if(receipts)sendChat(target,{type:'chat-receipts',receipts});
   }
  }catch{reject('Не удалось сохранить статус сообщения');}
  return;
 }
 if(data.type!=='chat-send')return;
 const group=isGroup(data.to);
 const text=group&&data.card===undefined?cleanChatText(data.text):null;
 const message=group?(text&&{id:randomUUID(),from:client.workstation,to:data.to,text,time:Date.now()}):validateChatMessage(data,client.workstation,config.workstations);
 const submissionId=data.submissionId;
 if(!message||submissionId!==undefined&&(typeof submissionId!=='string'||!/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(submissionId))){
  reject('Недопустимый получатель или сообщение');return;
 }
 const allowed=()=>history===chat&&chatAuthorized(client)&&peerAllowed(message.to);
 let saved;
 try{
  saved=await history.sendMessage(message,{group,submissionId,allowed,enabled:enabledSeat});
 }catch{reject('Не удалось сохранить сообщение');return;}
 if(allowed())sendChat(client,{type:'chat-accepted',requestId,id:saved.message.id});
 if(!saved.duplicate&&history===chat&&enabledSeat(message.from)&&peerAllowed(message.to))publishChat(history,saved.message);
}
function recentlySeenPhones() {
 const cutoff=Date.now()-45*60*1000;
 return config.phones.filter(phone=>phone.enabled!==false&&(phonePresence.get(phone.token)??0)>cutoff);
}

function activeWorkstations() {
 return new Set([...sockets.clients].filter(client=>
  client.workstation&&client.readyState===WebSocket.OPEN&&canDeliver(client.workstation)
 ).map(client=>client.workstation));
}

function setupRoute(phones=recentlySeenPhones(),connected=activeWorkstations()) {
 const allowed=new Set();
 for(const phone of phones){
  for(const id of recipients(config,phone.id))if(connected.has(id))allowed.add(id);
 }
 return allowed;
}

function reportRoute() {
 const allowed=setupRoute();
 if(allowed.size)onboarding?.mark('route');
 return allowed;
}

function reportSetup() {
 if(config.workstations.some(workstation=>workstation.enabled!==false))onboarding?.mark('workstation');
 reportRoute();
 onboarding?.schedule();
}

function markPhone(phone) {
 phonePresence.set(phone.token,Date.now());
 onboarding?.mark('phone');
 reportRoute();
}

function testEvent(){
 return {type:'call',id:'test:'+randomUUID(),source:'Проверка Call Bridge',phone:'Тестовый звонок',name:'Тестовый звонок',time:Date.now(),clients:[]};
}
function broadcast(event,allowed,expectAck=false){
 const payload=JSON.stringify(event);
 let count=0;
 for(const client of sockets.clients){
  if(client.readyState!==WebSocket.OPEN||!allowed.has(client.workstation)||!canDeliver(client.workstation))continue;
  if(expectAck)testAcks.set(client,{id:event.id,expires:Date.now()+120000});
  client.send(payload);
  count++;
 }
 return count;
}
function testCall(){
 const allowed=new Set(config.workstations.filter(w=>w.enabled!==false).map(w=>w.id));
 return broadcast(testEvent(),allowed);
}
const pairing=pairingStore();
const {server,bind,secure,tlsStatus,trustCertificate}=createTransport(async(req,res)=>{
 const reply=(code,body)=>{res.writeHead(code,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(body));};
 if(req.url==='/chat-files'||/^\/chat-files\/[a-f0-9-]{36}$/.test(req.url)){
  if(!req.socket.encrypted&&!development)return reply(403,{});
  await attachmentRecovery;
  const token=req.headers.authorization?.replace(/^Bearer /,'');
  const seat=authenticate(config.workstations,token);
  if(!seat||!canDeliver(seat.id))return reply(403,{});
  const store=files,history=chat;
  const stillAllowed=()=>store===files&&authenticate(config.workstations,token)?.id===seat.id&&canDeliver(seat.id);
  if(req.method==='POST'&&req.url==='/chat-files'){
   let name,to;
   try{name=decodeURIComponent(req.headers['x-file-name']||'');to=decodeURIComponent(req.headers['x-chat-to']||'');}catch{return reply(400,{});}
   const group=isGroup(to);
   if(group){try{await history.load();}catch{return reply(503,{});}}
   const grant=group?history.groupGrant(to,seat.id):null;
   const peer=()=>group?Boolean(grant&&grant===history.groupGrant(to,seat.id)):to!==seat.id&&enabledSeat(to);
   if(!stillAllowed())return reply(403,{});
   if(!safeFileName(name)||!peer()||req.headers['content-type']!=='application/octet-stream')return reply(400,{});
   const requestId=req.headers['x-upload-id'];
   if(requestId!==undefined&&(typeof requestId!=='string'||!/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(requestId)))return reply(400,{});
   if(Number(req.headers['content-length'])>MAX_FILE_BYTES)return reply(413,{});
   if(fileTransfers.size>=MAX_CONCURRENT_TRANSFERS||fileTransfers.has(seat.id))return reply(429,{error:'Повторите передачу позже'});
   fileTransfers.add(seat.id);
   let size=0,parts=[];
   try{
    for await(const part of req){size+=part.length;if(size>MAX_FILE_BYTES){reply(413,{});return;}parts.push(part);}
    if(!size||!stillAllowed()||!peer())return reply(403,{});
    const bytes=Buffer.concat(parts);
    const digest=createHash('sha256').update(bytes).digest('hex');
    if(requestId){
     const prior=await history.findUpload(seat.id,requestId);
     if(!stillAllowed()||!peer())return reply(403,{});
     if(prior){
      if(prior.to!==to||prior.attachment?.name!==safeFileName(name)||prior.uploadDigest!==digest||group&&!history.groupCanRead(prior,seat.id))return reply(409,{error:'Повторная отправка файла недоступна'});
      const completed=await store.commit(prior.attachment.id);
      if(!stillAllowed()||!peer())return reply(403,{});
      if(completed)publishChat(history,prior);
      return reply(200,{id:prior.attachment.id,duplicate:true});
     }
    }
    const attachment=await store.save({from:seat.id,to,name,bytes,group,pending:true});
    if(!stillAllowed()||!peer()){await store.remove(attachment.id);return reply(403,{});}
    let message={id:randomUUID(),from:seat.id,to,text:'',time:Date.now(),attachment,...(requestId?{uploadRequestId:requestId,uploadDigest:digest}:{})};
    try{message=group?await history.appendGroup(message,()=>stillAllowed()&&peer(),enabledSeat):await history.append(message);}catch(error){await store.remove(attachment.id);throw error;}
    await store.commit(attachment.id);
    if(!stillAllowed()||!peer())return reply(403,{});
    publishChat(history,message);
    return reply(201,{id:attachment.id});
   }catch{if(!res.destroyed&&!res.headersSent)return reply(400,{error:'Не удалось сохранить файл'});}
   finally{fileTransfers.delete(seat.id);}
  }
  if(req.method==='GET'&&req.url!=='/chat-files'){
   try{
    const id=req.url.slice('/chat-files/'.length);
    let groupMessage;
    const result=await store.get(id,seat.id,async()=>{
     groupMessage=await history.groupAttachment(id,seat.id);
     return stillAllowed()&&groupMessage;
    });
    if(!result||!stillAllowed())return reply(404,{});
    if(result.meta.group?!history.groupCanRead(groupMessage,seat.id):!enabledSeat(result.meta.from===seat.id?result.meta.to:result.meta.from))return reply(404,{});
    res.writeHead(200,{'Content-Type':'application/octet-stream','Content-Length':result.bytes.length,'Content-Disposition':'attachment; filename="attachment"','X-Content-Type-Options':'nosniff','Cache-Control':'no-store'});
    return res.end(result.bytes);
   }catch{return reply(404,{});}
  }
  return reply(405,{});
 }
 if(req.method==='GET'&&req.url==='/health'){
 if(!req.socket.encrypted)return reply(404,{});
 return reply(200,{service:'call-bridge',version:1});
 }
 if(req.method==='POST'&&req.url==='/pair'){
 if(!req.socket.encrypted&& !['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress))return reply(403,{});
 try{let raw='';for await(const part of req){raw+=part;if(Buffer.byteLength(raw)>1024)return reply(413,{});}const p=JSON.parse(raw);const result=pairing.consume(p.code,p.kind,config);return result?reply(200,result):reply(403,{error:'Invalid or expired code'});}catch{return reply(400,{});}
 }
 if(req.method!=='POST'||!['/call','/phone-presence','/call-control'].includes(req.url))return reply(404,{});
 if(req.url!=='/call'&&!req.socket.encrypted&&!development)return reply(403,{});
 const source=authenticate(config.phones,req.headers.authorization?.replace(/^Bearer /,''));
 if(!source)return reply(401,{});
 if(req.url==='/phone-presence'){
  try{
   let raw='';
   for await(const part of req){raw+=part;if(Buffer.byteLength(raw)>256)return reply(413,{});}
   if(authenticate(config.phones,source.token)?.id!==source.id)return reply(401,{});
   if(raw){
    const input=JSON.parse(raw);
    if(!input||typeof input!=='object'||Array.isArray(input))return reply(400,{});
    const {channels}=input;
    if(channels!==undefined){
     if(channels!==null&&
       (!Number.isInteger(channels.max)||channels.max<0||channels.max>99||
        !Number.isInteger(channels.vk)||channels.vk<0||channels.vk>99))return reply(400,{});
     if(channels===null)channelReports.delete(source.id);
     else channelReports.set(source.id,{token:source.token,time:Date.now(),channels:{max:channels.max,vk:channels.vk}});
     publishChannels();
    }
   }
   markPhone(source);
   return reply(200,{ok:true});
  }catch{return reply(400,{});}
 }
 try{
 let raw='';for await(const part of req){raw+=part;if(raw.length>4096)return reply(413,{});}
 const p=JSON.parse(raw);
 if(req.url==='/call-control'){
  if(authenticate(config.phones,source.token)?.id!==source.id)return reply(401,{});
  if(!validCallStates(p?.calls))return reply(400,{});
  return reply(200,{commands:liveCalls.poll(source,p.calls)});
 }
 if(typeof p.id!=='string'||!p.id||p.id.length>100||typeof p.phone!=='string'||p.phone.length>80||!Number.isFinite(p.time)||Math.abs(Date.now()-p.time)>120000)return reply(400,{});
 const id=source.id+':'+p.id;
 for(const [key,t] of seen)if(Date.now()-t>120000)seen.delete(key);
 if(seen.has(id))return reply(200,{duplicate:true});
 seen.set(id,Date.now());
 markPhone(source);
 const account=licensing;
 const routed=recipients(config,source.id);
 const contacts=routed.some(canDeliver)?await crm.lookup(p.phone):[];
 const event={type:'call',id,source:source.name,phone:p.phone,name:String(p.name||'').slice(0,200),time:p.time,clients:contacts.length?contacts:clients.lookup(p.phone)};
 if(account!==licensing||authenticate(config.phones,req.headers.authorization?.replace(/^Bearer /,''))?.id!==source.id)
  return reply(200,{ok:true});
 const allowed=new Set(recipients(config,source.id));
 broadcast(event,allowed);
 return reply(200,{ok:true});
 }catch{return reply(400,{error:'Invalid request'});}
});
server.on('upgrade',(req,socket,head)=>{
 if(req.url!=='/ws'){socket.destroy();return;}
 sockets.handleUpgrade(req,socket,head,c=>{
 const timer=setTimeout(()=>c.close(1008),5000);
 c.on('error',()=>{});c.on('close',()=>clearTimeout(timer));
 c.on('pong',()=>{if(c.workstation&&canDeliver(c.workstation)){c.isAlive=true;onboarding?.mark('widget');reportRoute();}});
 c.on('message',async raw=>{
 if(c.workstation){
  const message=raw.toString();
  if(message.startsWith('{')){await chatMessage(c,message);return;}
  if(message==='ping'){c.send(JSON.stringify({type:'pong'}));return;}
  const ack=testAcks.get(c);
  if(ack&&ack.expires>Date.now()&&message==='received:'+ack.id&&canDeliver(c.workstation)){
   testAcks.delete(c);
   onboarding?.mark('test');
  }
  return;
 }
 const w=authenticate(config.workstations,raw.toString());if(!w||c.authPending)return c.close(1008);c.authPending=true;clearTimeout(timer);if(licensing?!await licensing.renew(w.id):!development)return c.close(1008,'License unavailable');if(c.readyState!==WebSocket.OPEN||!authenticate(config.workstations,w.token))return c.close(1008);for(const other of sockets.clients)if(other!==c&&other.workstation===w.id)other.terminate();
 c.workstation=w.id;c.deviceToken=w.token;c.isAlive=true;clearTimeout(timer);c.send(JSON.stringify({type:'ready',fields:clientFields()}));
 const activeCalls=liveCalls.forSeat(c);
 if(activeCalls.length)sendChat(c,{type:'call-states',calls:activeCalls});
 publishChannels();
 c.channelState??=null;
 await chatHistory(c);
 onboarding?.mark('widget');reportRoute();
 });
 });
});
const gatewayStarted=new Promise(resolve=>server.once('listening',resolve));
server.listen(8765,bind,()=>{
 console.log('Local gateway port 8765: '+(secure?'TLS':'HTTP isolated test only'));
 if(secure&&process.env.CALL_BRIDGE_DISCOVERY==='1'){
 const s=setupStatus({config,secure,bind,activated:!!licensing,configured:false,connectedSeats:0,excelLoaded:false});
 const tls=tlsStatus(s.addresses);
 const stop=advertise(tls.addresses);server.once('close',stop);
 }
});

let deviceFlow=null;

function signOut() {
 clearActivation();
  chatScope=chatPath(null);
  chat=localChatStore(chatScope);
 files=localFileStore(join(dirname(chatPath(null)),'files'));
 onboarding?.stop();
 licensing=null;
 onboarding=null;
 deviceFlow=null;
 phonePresence.clear();
 channelReports.clear();
 liveCalls.clear();
 pairing.invalidate();
 for(const client of sockets.clients)client.terminate();
 return {activated:false};
}

function installLicense(settings){
 const next=createLicenseClient(settings);
 saveActivation(settings);
  chatScope=chatPath(settings);
  chat=localChatStore(chatScope);
 files=localFileStore(join(dirname(chatPath(settings)),'files'));
 licensing=next;
 channelReports.clear();
 liveCalls.clear();
 onboarding=onboardingReporter(settings);
 deviceFlow=null;
 for(const c of sockets.clients)c.terminate();
 reportSetup();
 return {activated:true};
}
const admin=startAdmin(()=>config,next=>{
 const priorPeers=JSON.stringify(chatPeers());
 pairing.invalidate();
 config=next;
 const peersChanged=priorPeers!==JSON.stringify(chatPeers());
 for(const c of sockets.clients){
  if(c.workstation&&!authenticate(config.workstations,c.deviceToken))c.terminate();
  else if(peersChanged&&chatAuthorized(c))void chatHistory(c);
 }
 for(const token of phonePresence.keys())if(!authenticate(config.phones,token))phonePresence.delete(token);
 reportSetup();
},clients,crm,pairing,{
 setup:()=>{
  const phones=recentlySeenPhones();
  const workstations=activeWorkstations();
  const excel=clients.status();
  const s=setupStatus({config,secure,bind,activated:!!licensing,configured:(()=>{try{loadAuthority();return true;}catch{return false;}}),connectedSeats:workstations.size,excelLoaded:excel.loaded});
  const tls=tlsStatus(s.addresses);
  return {...s,addresses:tls.addresses,tls,excel,crm:crm.status(),caFingerprint:tls.addresses.length?(trustCertificate()?.fingerprint256??null):null,
   discovery:discoveryRecord(secure,tls.addresses),connectedPhones:phones.length,routeReady:setupRoute(phones,workstations).size>0,
   testConfirmed:onboarding?.testConfirmed()??false};
 },
 trustCertificate,
 testCall,
 onboardingTest:()=>broadcast(testEvent(),reportRoute(),true),
 status:async()=>{
  let loginUrl=null;
  try{loginUrl=accountUrl(loadAuthority());}catch{}
  const currentLicense=licensing;
  const accountEmail=currentLicense ? await currentLicense.accountEmail() : null;
  return {configured:!!loginUrl,activated:!!licensing,development,loginUrl,
   accountEmail:currentLicense===licensing ? accountEmail : null};
 },
 signOut,
 deviceStart:async()=>{if(licensing)throw Error('Установка уже активирована');const flow=deviceActivation(loadAuthority());const result=await flow.start();deviceFlow=flow;return result;},
 devicePoll:async()=>{if(licensing)return {activated:true};if(!deviceFlow)throw Error('Начните вход заново');const settings=await deviceFlow.poll();return settings?installLicense(settings):{activated:false};},
 deviceCancel:()=>{deviceFlow=null;return {cancelled:true};},
 activate:async code=>{if(licensing)throw Error('Установка уже активирована');return installLicense(await activate(loadAuthority(),code));}
},()=>{
 const message=JSON.stringify({type:'client-fields',fields:clientFields()});
 for(const client of sockets.clients){
  if(client.workstation&&client.readyState===WebSocket.OPEN&&canDeliver(client.workstation))client.send(message);
 }
});

const startupHistory=chat,startupFiles=files;
attachmentRecovery=Promise.all([gatewayStarted,new Promise(resolve=>admin.once('listening',resolve))])
 .then(()=>startupFiles.recover(()=>startupHistory.attachmentIds()))
 .catch(()=>console.warn('Interrupted chat attachments could not be recovered'));

setInterval(()=>{if(!licensing)return;for(const c of sockets.clients)if(c.workstation)licensing.renew(c.workstation).then(ok=>{if(!ok)c.close(1008,'License unavailable');});},60000).unref();

reportSetup();
setInterval(reportSetup,60000).unref();
setInterval(()=>{
 for(const client of sockets.clients){
  if(!client.workstation||client.readyState!==WebSocket.OPEN)continue;
  if(!client.isAlive){client.terminate();continue;}
  client.isAlive=false;
  client.ping();
 }
},30000).unref();

