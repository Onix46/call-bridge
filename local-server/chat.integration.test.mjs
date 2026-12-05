import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {once} from 'node:events';
import {randomUUID} from 'node:crypto';
import WebSocket from 'ws';
import {localFileStore} from './chat-files.mjs';
import {localChatStore} from './chat.mjs';
const wait=async(fn,ms=5000)=>{const end=Date.now()+ms;while(Date.now()<end){if(fn())return;await new Promise(r=>setTimeout(r,25));}throw Error('Chat timeout');};
test('gateway startup recovers a recorded attachment and clears an interrupted upload',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'cb-chat-files-boot-'));
 const token='a'.repeat(64),other='b'.repeat(64),busy='c'.repeat(64);
 await writeFile(join(dir,'local-config.json'),JSON.stringify({
  phones:[],workstations:[{id:'one',token},{id:'two',token:other},{id:'busy',token:busy}],routes:[]
 }));
 const storage=join(dir,'chat-data','unactivated');
 const store=localFileStore(join(storage,'files'));
 const payload={from:'one',to:'two',name:'local.txt',bytes:Buffer.from('recorded bytes'),pending:true};
 const attachment=await store.save(payload);
 const interrupted=await store.save(payload);
 const message={id:randomUUID(),from:'one',to:'two',text:'',time:1,attachment};
 const newer=Array.from({length:105},(_,i)=>({id:randomUUID(),from:'two',to:'busy',text:'recent',time:i+2}));
 await writeFile(join(storage,'messages.json'),JSON.stringify([message,...newer]));
 const child=spawn(process.execPath,[fileURLToPath(new URL('./server.mjs',import.meta.url))],{
  cwd:dir,env:{...process.env,CALL_BRIDGE_UNSAFE_TEST_ONLY:'1',CALL_BRIDGE_BIND:'127.0.0.1',CALL_BRIDGE_TLS_CERT:'',CALL_BRIDGE_TLS_KEY:''},
  stdio:['ignore','pipe','pipe']
 });
 t.after(async()=>{
  if(child.exitCode===null&&child.signalCode===null){const exited=once(child,'exit');child.kill();await exited;}
  await rm(dir,{recursive:true,force:true});
 });
 let output='';child.stdout.on('data',data=>{output+=data;});
 await wait(()=>output.includes('Local gateway port 8765')&&output.includes('127.0.0.1:8766/#'));
 const download=id=>fetch('http://127.0.0.1:8765/chat-files/'+id,{headers:{Authorization:'Bearer '+other}});
 const recovered=await download(attachment.id);
 assert.equal(recovered.status,200);
 assert.equal(await recovered.text(),'recorded bytes');
 assert.equal((await download(interrupted.id)).status,404);
 await assert.rejects(store.commit(interrupted.id),{code:'ENOENT'});
 const socket=new WebSocket('ws://127.0.0.1:8765/ws');
 t.after(()=>socket.terminate());
 const frames=[];socket.on('message',raw=>frames.push(JSON.parse(raw.toString())));
 await once(socket,'open');
 socket.send(other);
 await wait(()=>frames.some(frame=>frame.type==='chat-history'));
 const snapshot=frames.find(frame=>frame.type==='chat-history');
 assert.equal(snapshot.messages.length,100);
 assert.equal(snapshot.messages.some(item=>item.id===message.id),false);
 assert.deepEqual(snapshot.unread,[{id:message.id,from:'one'}]);
 socket.terminate();
});
test('two authenticated workstations exchange durable local private messages',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'cb-direct-chat-'));
 const w=(id,char,enabled=true)=>({id,name:id,token:char.repeat(64),enabled});
 const one=w('one','a'),two=w('two','b'),disabled=w('disabled','c',false),third=w('third','d');
 await writeFile(join(dir,'local-config.json'),JSON.stringify({phones:[],workstations:[one,two,disabled,third],routes:[]}));
 const child=spawn(process.execPath,[fileURLToPath(new URL('./server.mjs',import.meta.url))],{
  cwd:dir,env:{...process.env,CALL_BRIDGE_UNSAFE_TEST_ONLY:'1',CALL_BRIDGE_BIND:'127.0.0.1',CALL_BRIDGE_TLS_CERT:'',CALL_BRIDGE_TLS_KEY:''},
  stdio:['ignore','pipe','pipe']
 });
 let output='';child.stdout.on('data',d=>output+=d);child.stderr.on('data',d=>output+=d);
 const sockets=[];
 t.after(async()=>{for(const socket of sockets)socket.terminate();if(child.exitCode===null){const exited=once(child,'exit');child.kill();await exited;}await rm(dir,{recursive:true,force:true});});
 await wait(()=>output.includes('Local gateway port 8765'));
 async function connect(device){
  const socket=new WebSocket('ws://127.0.0.1:8765/ws');sockets.push(socket);
  const frames=[];socket.on('message',raw=>frames.push(JSON.parse(raw.toString())));
  await once(socket,'open');socket.send(device.token);
  await wait(()=>frames.some(m=>m.type==='chat-history'));
  return {socket,frames};
 }
 let a=await connect(one);
 const b=await connect(two);
 assert.deepEqual(a.frames.find(m=>m.type==='chat-history').peers.map(p=>p.id),['two','third']);
 a.socket.send(JSON.stringify({type:'chat-send',to:'disabled',text:'not allowed'}));
 await wait(()=>a.frames.some(m=>m.type==='chat-error'));
 assert.equal(b.frames.some(m=>m.type==='chat-message'),false);
 const textRequest=randomUUID();
 const submissionId=randomUUID();
 a.socket.send(JSON.stringify({type:'chat-send',to:'two',text:'Hello local',requestId:textRequest,submissionId}));
 await wait(()=>a.frames.some(m=>m.type==='chat-message')&&b.frames.some(m=>m.type==='chat-message'));
 const posted=b.frames.find(m=>m.type==='chat-message').message;
 assert.deepEqual(a.frames.find(m=>m.type==='chat-accepted'),{type:'chat-accepted',requestId:textRequest,id:posted.id});
 assert.equal(posted.text,'Hello local');assert.equal(posted.from,'one');assert.equal(posted.to,'two');
 assert.equal(posted.submissionId,undefined);
 const outsider=await connect(third);
 const send=(client,payload)=>client.socket.send(JSON.stringify(payload));
 async function page(client,peer,before,type='chat-page'){
  const requestId=randomUUID();
  send(client,{type:'chat-page',peer,before,requestId});
  await wait(()=>client.frames.some(m=>m.type===type&&m.requestId===requestId));
  return client.frames.find(m=>m.type===type&&m.requestId===requestId);
 }
 assert.deepEqual((await page(a,'two')).messages,[posted]);
 assert.deepEqual((await page(outsider,'one')).messages,[]);
 assert.deepEqual((await page(outsider,'one',posted.id)).messages,[]);
 await page(a,'disabled',undefined,'chat-error');
 send(outsider,{type:'chat-receipt',ids:[posted.id],read:true});
 send(a,{type:'chat-receipt',ids:[posted.id],read:true});
 await page(outsider,'one');
 assert.equal((await page(a,'two')).messages[0].readAt,undefined);
 send(b,{type:'chat-receipt',ids:[posted.id],read:false});
 await wait(()=>a.frames.some(m=>m.type==='chat-receipts'&&m.receipts[0].deliveredAt));
 const delivered=a.frames.find(m=>m.type==='chat-receipts').receipts[0];
 assert.equal(delivered.id,posted.id);
 assert.equal(delivered.readAt,undefined);
 send(b,{type:'chat-receipt',ids:[posted.id],read:true});
 await wait(()=>a.frames.some(m=>m.type==='chat-receipts'&&m.receipts[0].readAt));
 const read=a.frames.find(m=>m.type==='chat-receipts'&&m.receipts[0].readAt).receipts[0];
 assert.equal(read.deliveredAt,delivered.deliveredAt);
 assert.ok(read.readAt>=read.deliveredAt);
 send(b,{type:'chat-receipt',ids:[posted.id],read:false});
 assert.equal((await page(a,'two')).messages[0].readAt,read.readAt);
 assert.equal(outsider.frames.some(m=>m.type==='chat-receipts'),false);
 a.socket.terminate();
 a=await connect(one);
 const retryText=randomUUID(),changedText=randomUUID();
 send(a,{type:'chat-send',to:'two',text:'Hello local',requestId:retryText,submissionId});
 send(a,{type:'chat-send',to:'two',text:'Edited after sending',requestId:changedText,submissionId});
 await wait(()=>a.frames.some(m=>m.type==='chat-accepted'&&m.requestId===retryText)&&a.frames.some(m=>m.type==='chat-error'&&m.requestId===changedText));
 assert.equal(a.frames.find(m=>m.requestId===retryText).id,posted.id);
 assert.equal((await page(a,'two')).messages.length,1);
 assert.equal(b.frames.filter(m=>m.type==='chat-message').length,1);
 b.socket.terminate();
 const reconnected=await connect(two);
 assert.deepEqual(reconnected.frames.find(m=>m.type==='chat-history').messages.map(m=>m.text),['Hello local']);
 assert.equal(reconnected.frames.find(m=>m.type==='chat-history').messages[0].id,posted.id);
 assert.equal(reconnected.frames.find(m=>m.type==='chat-history').messages[0].readAt,read.readAt);
 const base='http://127.0.0.1:8765/chat-files';
 const upload=(token,to,name,body,requestId)=>fetch(base,{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/octet-stream','X-Chat-To':encodeURIComponent(to),'X-File-Name':encodeURIComponent(name),...(requestId?{'X-Upload-Id':requestId}:{})},body});
 const download=(id,token)=>fetch(base+'/'+id,{headers:{Authorization:'Bearer '+token}});
 assert.equal((await upload(disabled.token,'two','a.txt','private')).status,403);
 assert.equal((await upload(one.token,'two','../a.txt','private')).status,400);
 assert.equal((await upload(one.token,'disabled','a.txt','private')).status,400);
 const requestId=randomUUID();
 const saved=await upload(one.token,'two','Документ.txt','private bytes',requestId);
 assert.equal(saved.status,201);
 const {id}=await saved.json();
 const retry=await upload(one.token,'two','Документ.txt','private bytes',requestId);
 assert.equal(retry.status,200);assert.deepEqual(await retry.json(),{id,duplicate:true});
 assert.equal((await upload(one.token,'two','Документ.txt','different bytes',requestId)).status,409);
 await wait(()=>reconnected.frames.some(m=>m.type==='chat-message'&&m.message.attachment?.id===id));
 assert.equal((await download(id,third.token)).status,404);
 assert.equal((await download(id,disabled.token)).status,403);
 const fetched=await download(id,two.token);
 assert.equal(fetched.status,200);assert.equal(await fetched.text(),'private bytes');
 reconnected.socket.terminate();
 const after=await connect(two);
 assert.equal(after.frames.find(m=>m.type==='chat-history').messages.at(-1).attachment.id,id);
 assert.equal(after.frames.find(m=>m.type==='chat-history').messages.filter(m=>m.attachment?.id===id).length,1);

 async function saveGroup(client,name,members,groupId,type='chat-group-saved',submissionId){
  const requestId=randomUUID();
  send(client,{type:'chat-group-save',name,members,id:groupId,requestId,submissionId});
  await wait(()=>client.frames.some(m=>m.type===type&&m.requestId===requestId));
  return client.frames.find(m=>m.type===type&&m.requestId===requestId);
 }
 await saveGroup(a,'Invalid',[disabled.id],undefined,'chat-error');
 const createId=randomUUID();
 const group=(await saveGroup(a,'Рабочие файлы',['two'],undefined,'chat-group-saved',createId)).id;
 a.socket.terminate();
 a=await connect(one);
 assert.equal((await saveGroup(a,'Рабочие файлы',['two'],undefined,'chat-group-saved',createId)).id,group);
 await saveGroup(a,'Другая группа',['two'],undefined,'chat-error',createId);
 assert.equal(a.frames.filter(m=>m.type==='chat-history').at(-1).peers.filter(peer=>peer.group).length,1);
 assert.match(group,/^group:/);
 const groupPeer=client=>client.frames.filter(m=>m.type==='chat-history').at(-1).peers.find(peer=>peer.id===group);
 assert.deepEqual(groupPeer(a),{id:group,name:'Рабочие файлы',group:true,editable:true,members:['one','two']});
 assert.equal(groupPeer(after).editable,false);
 assert.equal(groupPeer(outsider),undefined);
 await page(outsider,group,undefined,'chat-error');
 await saveGroup(after,'Unauthorized',['one','third'],group,'chat-error');

 const groupRequest=randomUUID();
 const groupSubmission=randomUUID(),groupRetry=randomUUID();
 send(a,{type:'chat-send',to:group,text:'Text for group',requestId:groupRequest,submissionId:groupSubmission});
 send(a,{type:'chat-send',to:group,text:'Text for group',requestId:groupRetry,submissionId:groupSubmission});
 await wait(()=>after.frames.some(m=>m.type==='chat-message'&&m.message.group===true));
 const groupText=after.frames.find(m=>m.type==='chat-message'&&m.message.group===true).message;
 assert.equal(groupText.audience,undefined);
 assert.equal(groupText.submissionId,undefined);
 assert.equal(groupText.text,'Text for group');
 await wait(()=>a.frames.some(m=>m.type==='chat-accepted'&&m.requestId===groupRetry));
 assert.equal(a.frames.find(m=>m.requestId===groupRetry).id,groupText.id);
 assert.equal((await page(a,group)).messages.length,1);
 assert.equal(outsider.frames.some(m=>m.type==='chat-message'&&m.message.to===group),false);
 send(after,{type:'chat-receipt',ids:[groupText.id],read:true});
 await wait(()=>a.frames.some(m=>m.type==='chat-receipts'&&m.receipts.some(receipt=>receipt.id===groupText.id&&receipt.readCount===1)));

 const groupUpload=await upload(one.token,group,'Файл группы.txt','corporate bytes',randomUUID());
 assert.equal(groupUpload.status,201);
 const {id:groupFile}=await groupUpload.json();
 assert.equal((await download(groupFile,two.token)).status,200);
 assert.equal((await download(groupFile,third.token)).status,404);
 await saveGroup(a,'Рабочие файлы',['two','third'],group);
 assert.deepEqual((await page(outsider,group)).messages,[]);
 assert.equal((await download(groupFile,third.token)).status,404);
 const newFileUpload=await upload(one.token,group,'Файл для всех.txt','new bytes',randomUUID());
 assert.equal(newFileUpload.status,201);
 const {id:newFile}=await newFileUpload.json();
 assert.equal((await download(newFile,third.token)).status,200);
 await saveGroup(a,'Рабочие файлы',['third'],group);
 assert.equal(groupPeer(after),undefined);
 assert.equal((await download(groupFile,two.token)).status,404);
 assert.equal((await download(newFile,two.token)).status,404);
 await page(after,group,undefined,'chat-error');
 await saveGroup(a,'Рабочие файлы',['third','two'],group);
 assert.deepEqual((await page(after,group)).messages,[]);
 assert.equal((await download(newFile,two.token)).status,404);

 async function chatRequest(client,data,type){
  const requestId=randomUUID();
  send(client,{...data,requestId});
  await wait(()=>client.frames.some(m=>m.type===type&&m.requestId===requestId));
  return client.frames.find(m=>m.type===type&&m.requestId===requestId);
 }
 const task={type:'chat-task-create',submissionId:randomUUID(),to:'two',title:'Проверить поставку',description:'Сверить накладную',due:'2026-12-10'};
 await chatRequest(a,{...task,due:'2026-02-31'},'chat-error');
 await chatRequest(a,{...task,to:'disabled'},'chat-error');
 await chatRequest(a,task,'chat-task-saved');
 await chatRequest(a,task,'chat-task-saved');
 await wait(()=>after.frames.some(m=>m.type==='chat-task'&&m.task.id===task.submissionId&&m.task.status==='open'));
 assert.equal(outsider.frames.some(m=>m.type==='chat-task'),false);
 const updateTask={type:'chat-task-update',id:task.submissionId,revision:1,status:'done'};
 await chatRequest(outsider,updateTask,'chat-error');
 await chatRequest(a,updateTask,'chat-error');
 await chatRequest(after,{...updateTask,revision:2},'chat-error');
 await chatRequest(after,updateTask,'chat-task-saved');
 await chatRequest(after,updateTask,'chat-task-saved');
 await chatRequest(after,{...updateTask,status:'doing'},'chat-error');
 await wait(()=>a.frames.some(m=>m.type==='chat-task'&&m.task.id===task.submissionId&&m.task.status==='done'));

 const card=[{label:'Телефон',value:'+7 000 000-00-00'},{label:'Клиент',value:'Тестовая запись'}];
 await chatRequest(a,{type:'chat-send',to:group,text:'Карточка клиента',card},'chat-error');
 await chatRequest(a,{type:'chat-send',to:'two',text:'Карточка клиента',card:[{label:'x',value:'X'.repeat(501)}]},'chat-error');
 const shared=await chatRequest(a,{type:'chat-send',to:'two',text:'Карточка клиента',card},'chat-accepted');
 await wait(()=>after.frames.some(m=>m.type==='chat-message'&&m.message.id===shared.id));
 assert.deepEqual((await page(after,'one')).messages.find(message=>message.id===shared.id).card,card);
 assert.equal((await page(outsider,'one')).messages.some(message=>message.id===shared.id),false);
 after.socket.terminate();
 const final=await connect(two);
 const tasks=final.frames.find(message=>message.type==='chat-history').tasks;
 assert.equal(tasks.length,1);
 assert.equal(tasks[0].status,'done');
 assert.equal(tasks[0].revision,2);
 assert.ok(final.frames.find(message=>message.type==='chat-history').messages.some(message=>message.id===shared.id));
});

