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
const wait=async(fn,ms=5000)=>{const end=Date.now()+ms;while(Date.now()<end){if(fn())return;await new Promise(r=>setTimeout(r,25));}throw Error('Chat timeout');};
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
 const a=await connect(one),b=await connect(two);
 assert.deepEqual(a.frames.find(m=>m.type==='chat-history').peers.map(p=>p.id),['two','third']);
 a.socket.send(JSON.stringify({type:'chat-send',to:'disabled',text:'not allowed'}));
 await wait(()=>a.frames.some(m=>m.type==='chat-error'));
 assert.equal(b.frames.some(m=>m.type==='chat-message'),false);
 const textRequest=randomUUID();
 a.socket.send(JSON.stringify({type:'chat-send',to:'two',text:'Hello local',requestId:textRequest}));
 await wait(()=>a.frames.some(m=>m.type==='chat-message')&&b.frames.some(m=>m.type==='chat-message'));
 const posted=b.frames.find(m=>m.type==='chat-message').message;
 assert.deepEqual(a.frames.find(m=>m.type==='chat-accepted'),{type:'chat-accepted',requestId:textRequest,id:posted.id});
 assert.equal(posted.text,'Hello local');assert.equal(posted.from,'one');assert.equal(posted.to,'two');
 b.socket.terminate();
 const reconnected=await connect(two);
 assert.deepEqual(reconnected.frames.find(m=>m.type==='chat-history').messages.map(m=>m.text),['Hello local']);
 assert.equal(reconnected.frames.find(m=>m.type==='chat-history').messages[0].id,posted.id);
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

});
