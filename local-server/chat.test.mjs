import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {localChatStore,validateChatMessage,MAX_CHAT_LENGTH} from './chat.mjs';
const seats=[{id:'one',enabled:true},{id:'two',enabled:true},{id:'off',enabled:false}];
test('direct chats validate sender, recipient and content',()=>{
 assert.equal(validateChatMessage({type:'chat-send',to:'one',text:'Hi'},'one',seats),null);
 assert.equal(validateChatMessage({type:'chat-send',to:'off',text:'Hi'},'one',seats),null);
 assert.equal(validateChatMessage({type:'chat-send',to:'two',text:'Hi'},'off',seats),null);
 assert.equal(validateChatMessage({type:'chat-send',to:'two',text:'   '},'one',seats),null);
 assert.equal(validateChatMessage({type:'chat-send',to:'two',text:'X'.repeat(MAX_CHAT_LENGTH+1)},'one',seats),null);
 assert.equal(validateChatMessage({type:'chat-send',to:'two',text:'hi\u0000'},'one',seats),null);
 const m=validateChatMessage({type:'chat-send',to:'two',text:' Hello '},'one',seats);
 assert.equal(m.text,'Hello'); assert.equal(m.from,'one');assert.equal(m.to,'two');
});
test('chat messages remain local, durable, ordered and scoped to participants',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'cb-chat-'));const path=join(dir,'private','messages.json');
 try{
  const store=localChatStore(path);
  const a=validateChatMessage({type:'chat-send',to:'two',text:'first'},'one',seats);
  const b=validateChatMessage({type:'chat-send',to:'one',text:'second'},'two',seats);
  await Promise.all([store.append(a),store.append(b)]);
  assert.deepEqual((await store.history('one',undefined,seats)).map(m=>m.text),['first','second']);
  assert.deepEqual((await localChatStore(path).history('two','one',seats)).map(m=>m.text),['first','second']);
  assert.deepEqual(await store.history('off',undefined,seats),[]);
  assert.deepEqual(await store.history('one','off',seats),[]);
  assert.equal((await readFile(path,'utf8')).includes('first'),true);
 }finally{await rm(dir,{recursive:true,force:true});}
});

test('invalid on-disk history is not overwritten',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'cb-chat-bad-'));const path=join(dir,'messages.json');
 try{
  await writeFile(path,'invalid JSON');
  const store=localChatStore(path);
  await assert.rejects(store.load());
  await assert.rejects(store.append(validateChatMessage({type:'chat-send',to:'two',text:'Hi'},'one',seats)));
  assert.equal(await readFile(path,'utf8'),'invalid JSON');
 }finally{await rm(dir,{recursive:true,force:true});}
});

test('dialog pages stay ordered and private when other chats fill the recent history',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'cb-chat-page-'));
 t.after(()=>rm(dir,{recursive:true,force:true}));
 const path=join(dir,'messages.json');
 const sequence=Array.from({length:65},(_,i)=>({id:randomUUID(),from:'one',to:'two',text:String(i),time:1}));
 const other=Array.from({length:110},()=>({id:randomUUID(),from:'one',to:'three',text:'other',time:1}));
 await writeFile(path,JSON.stringify([...sequence,...other]));
 const store=localChatStore(path);
 const first=await store.page('one','two');
 assert.deepEqual(first.messages,sequence.slice(35));
 await store.append({...sequence[0],id:randomUUID(),text:'new'});
 const second=await store.page('one','two',first.before);
 const last=await store.page('one','two',second.before);
 assert.deepEqual([...last.messages,...second.messages,...first.messages],sequence);
 assert.equal(last.before,null);
 assert.deepEqual(await store.page('one','two',other[0].id),{messages:[],before:null});
});

test('group membership, receipts and tasks survive reopening the local store',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'cb-chat-reopen-'));
 t.after(()=>rm(dir,{recursive:true,force:true}));
 const path=join(dir,'messages.json');
 const store=localChatStore(path);
 const allowed=id=>seats.some(seat=>seat.id===id&&seat.enabled);
 const direct=validateChatMessage({type:'chat-send',to:'two',text:'Personal note'},'one',seats);
 await store.append(direct);
 const creation={name:'Team',members:['two'],submissionId:randomUUID()};
 const group=await store.saveGroup(creation,'one',allowed);
 const message={id:randomUUID(),from:'one',to:group.id,text:'Group note',time:Date.now()};
 await store.appendGroup(message,()=>true,allowed);
 await store.receipt('two',[message.id],true,allowed);
 const taskDraft={to:'two',title:'Review',submissionId:randomUUID()};
 const task=await store.createTask(taskDraft,'one',allowed);
 await store.changeTask({id:task.id,status:'done',revision:1},'two',()=>true);

 // The previous gateway reads and rewrites this file as an array.
 const olderFormat=JSON.parse(await readFile(path,'utf8'));
 assert.deepEqual(olderFormat,[direct]);
 const reply=validateChatMessage({type:'chat-send',to:'one',text:'Personal reply'},'two',seats);
 await writeFile(path,JSON.stringify([...olderFormat,reply]));

 const reopened=localChatStore(path);
 await reopened.load();
 await reopened.saveGroup({id:group.id,name:'Renamed team',members:['two']},'one',allowed);
 assert.equal((await reopened.saveGroup(creation,'one',allowed)).id,group.id);
 assert.equal(reopened.groupsFor('two',seats)[0].name,'Renamed team');
 assert.equal(reopened.groupsFor('two',seats)[0].id,group.id);
 assert.deepEqual(reopened.groupsFor('off',seats),[]);
 assert.equal((await reopened.page('one',group.id)).messages[0].readCount,1);
 assert.deepEqual((await reopened.snapshot('two',seats)).unread,[{id:direct.id,from:'one'}]);
 const later={...message,id:randomUUID()};
 await reopened.appendGroup(later,()=>true,allowed);
 assert.deepEqual((await reopened.snapshot('two',seats)).unread,[{id:direct.id,from:'one'},{id:later.id,from:group.id}]);
 assert.deepEqual((await reopened.page('off',group.id)).messages,[]);
 assert.equal(reopened.tasksFor('two')[0].status,'done');
 assert.equal((await reopened.createTask(taskDraft,'one',seat=>seat==='one')).status,'done');
 assert.equal((await reopened.changeTask({id:task.id,status:'done',revision:1},'two',()=>true)).revision,2);
 await assert.rejects(reopened.changeTask({id:task.id,status:'doing',revision:1},'two',()=>true));
 assert.deepEqual(reopened.tasksFor('off'),[]);
 assert.deepEqual((await reopened.page('one','two')).messages,[direct,reply]);

 const sharedPath=path+'.workspace.json';
 const preview=JSON.parse(await readFile(sharedPath,'utf8'));
 await writeFile(path,JSON.stringify({...preview,messages:[direct,reply,...preview.messages]}));
 await rm(sharedPath);
 const migrated=localChatStore(path);
 await migrated.load();
 assert.deepEqual(JSON.parse(await readFile(path,'utf8')),[direct,reply]);
 assert.equal((await migrated.page('one',group.id)).messages[0].readCount,1);
 assert.equal(migrated.tasksFor('two')[0].status,'done');
});

test('retrying a saved client card after a gateway restart returns the original message',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'cb-chat-retry-'));
 t.after(()=>rm(dir,{recursive:true,force:true}));
 const path=join(dir,'messages.json');
 const card=[{label:'Код клиента',value:'0007'}];
 const first=validateChatMessage({type:'chat-send',to:'two',text:'Карточка клиента',card},'one',seats);
 const options={group:false,submissionId:randomUUID(),allowed:()=>true};
 const stored=await localChatStore(path).sendMessage(first,options);
 assert.equal(stored.duplicate,false);

 const restarted=localChatStore(path);
 const resend={...first,id:randomUUID(),time:Date.now()};
 const retry=await restarted.sendMessage(resend,options);
 assert.equal(retry.duplicate,true);
 assert.equal(retry.message.id,first.id);
 await assert.rejects(restarted.sendMessage({...resend,card:[{...card[0],value:'0008'}]},options));
 await assert.rejects(restarted.sendMessage(resend,{...options,allowed:()=>false}));
 assert.deepEqual((await restarted.page('two','one')).messages,[first]);
});

