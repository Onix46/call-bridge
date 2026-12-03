import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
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
