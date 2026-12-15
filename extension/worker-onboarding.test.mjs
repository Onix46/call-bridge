import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';

test('the widget saves test calls before acknowledgement and restores unread state', {timeout:3000}, async t=>{
 const testId='test:12345678-1234-4234-8234-123456789abc';
 const call={type:'call',id:testId,phone:'Тестовый звонок',clients:[]};
 const credentials={address:'wss://127.0.0.1:8765/ws',token:'a'.repeat(64)};
 const session={};
 const sent=[];
 const listener={addListener(){}};
 let socket,saveCalls;
 let socketCreated;
 const connected=new Promise(resolve=>{socketCreated=resolve;});
 const originalSocket=globalThis.WebSocket;
 const originalChrome=globalThis.chrome;
 globalThis.WebSocket=class {
  constructor(address){
   this.address=address;
   this.readyState=0;
   socket=this;
   socketCreated();
  }
  addEventListener(event,listener){if(event==='open')this.opened=listener;}
  open(){
   this.readyState=1;
   this.opened();
   this.onopen();
  }
  send(message){sent.push(message);}
  receive(message){return this.onmessage({data:JSON.stringify(message)});}
  close(){
   this.readyState=3;
   this.onclose({code:1000,reason:''});
  }
 };
 globalThis.chrome={
  storage:{
   local:{get:async()=>credentials,set:async change=>Object.assign(credentials,change)},
   session:{
    get:async()=>({...session}),
    set:async change=>{
     if(change.calls&&saveCalls)await saveCalls();
     Object.assign(session,change);
    }
   },
   onChanged:listener
  },
  runtime:{getURL:path=>path,onStartup:listener,onInstalled:listener,onMessage:listener},
  alarms:{create(){},onAlarm:listener},
  action:{setBadgeText:async()=>{}},
  notifications:{onClicked:listener},
  windows:{onBoundsChanged:{addListener(){}},create:async()=>({id:1}),get:async()=>({id:1,state:'normal'})}
 };
 t.after(async()=>{
  socket?.close();
  await new Promise(resolve=>setImmediate(resolve));
  globalThis.WebSocket=originalSocket;
  if(originalChrome===undefined)delete globalThis.chrome;
  else globalThis.chrome=originalChrome;
 });
 await import('./worker.js');
 await connected;
 assert.equal(socket.address,credentials.address);
 socket.open();
 assert.deepEqual(sent,[credentials.token]);

 await socket.receive(call);
 assert.equal(session.calls,undefined);
 assert.deepEqual(sent,[credentials.token]);
 await socket.receive({type:'ready',fields:[]});

 saveCalls=async()=>{throw Error('Storage write failed');};
 await assert.rejects(socket.receive(call),/Storage write failed/);
 assert.equal(session.calls,undefined);
 assert.deepEqual(sent,[credentials.token]);

 let finishSave,beginSave;
 const saving=new Promise(resolve=>{beginSave=resolve;});
 const allowedToPersist=new Promise(resolve=>{finishSave=resolve;});
 saveCalls=()=>{
  beginSave();
  return allowedToPersist;
 };
 const delivery=socket.receive(call);
 await saving;
 assert.equal(session.calls,undefined);
 assert.deepEqual(sent,[credentials.token]);
 finishSave();
 await delivery;
 assert.deepEqual(session.calls,[call]);
 assert.deepEqual(sent,[credentials.token,'received:'+testId]);

 saveCalls=undefined;
 await socket.receive(call);
 assert.deepEqual(session.calls,[call]);
 const ordinary={...call,id:'phone:ordinary'};
 await socket.receive(ordinary);
 assert.deepEqual(session.calls,[ordinary,call]);
 assert.deepEqual(sent,[credentials.token,'received:'+testId]);

 const read=Array.from({length:101},()=>randomUUID());
 credentials.chatReadState={scope:'installation',read,unread:[{id:randomUUID(),from:'peer'}]};
 const missed={id:randomUUID(),from:'peer'};
 await socket.receive({type:'chat-history',self:'self',scope:'installation',peers:[{id:'peer'}],messages:[],
  unread:[missed,...read.map(id=>({id,from:'peer'}))]});
 assert.deepEqual(session.chatUnread,[missed]);
 assert.deepEqual(session.chatMessages,[]);
 assert.deepEqual(sent.slice(2).map(JSON.parse),[
  {type:'chat-receipt',ids:read.slice(0,100),read:true},
  {type:'chat-receipt',ids:read.slice(100),read:true}
 ]);
});
