import assert from 'node:assert/strict';
import {once} from 'node:events';
import {mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {resolve, join} from 'node:path';
import {chromium, expect} from '@playwright/test';
import {WebSocketServer} from 'ws';

const folder = resolve(process.argv[2]);
const profile = await mkdtemp(join(tmpdir(),'cb-chromium-'));
const token = 'f'.repeat(64);
const phone = '+79000000000';
const order = {id:'excel:order',label:'Номер заказа'};
const code = '0007';
const gateway = new WebSocketServer({host:'127.0.0.1',port:0});
let context;
try {
 await once(gateway,'listening');
 const authenticated = new Promise((ok,reject)=>gateway.once('connection', socket=>{
  socket.once('message', data=>{
   if (String(data)!==token) return reject(new Error('Unexpected pairing token'));
   socket.send(JSON.stringify({type:'ready',fields:[order]}));
   ok(socket);
  });
 }));
 context = await chromium.launchPersistentContext(profile,{
  channel:'chromium',headless:false,viewport:null,
  args:['--disable-extensions-except='+folder,'--load-extension='+folder],
 });
 const worker = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker',{timeout:15000});
 const extension = new URL(worker.url()).host;
 const origin = 'chrome-extension://'+extension;
 await worker.evaluate(async ({token,port,order})=>{
  await chrome.storage.local.set({
   token,address:'ws://127.0.0.1:'+port+'/ws',
   callDisplay:{mode:'mini',mini:{phone:false,contact:false,[order.id]:true},full:{[order.id]:false}},
  });
 },{token,port:gateway.address().port,order});
 const socket = await Promise.race([authenticated,new Promise((_,reject)=>{
  setTimeout(()=>reject(new Error('Browser did not connect to test gateway')),10000).unref();
 })]);
 await expect.poll(()=>worker.evaluate(async ()=>{
  const {connected}=await chrome.storage.session.get('connected');
  return connected;
 })).toBe(true);
 console.log('PASS: Chromium loaded the shipped extension and connected to the local WebSocket');

 const opened = context.waitForEvent('page',{timeout:15000});
 socket.send(JSON.stringify({
  type:'call',id:'chromium-smoke',phone,time:Date.now(),source:'Тестовый телефон',
  clients:[{fields:[{...order,value:code}]}]
 }));
 const popup = await opened;
 await expect(popup).toHaveURL(origin+'/popup.html#call-window-mini');
 await expect(popup.locator('#calls')).toContainText(code);
 await expect(popup.locator('#calls')).not.toContainText(phone);
 const size = () => popup.evaluate(async()=>{
  const {width,height}=await chrome.windows.getCurrent();
  return {width,height};
 });
 const compact = await size();
 console.log('PASS: Incoming call opened the compact popup with the selected Excel field');

 async function copyAndPaste(label, value) {
  await popup.bringToFront();
  await popup.getByRole('button',{name:'Копировать поле «'+label+'»',exact:true}).click();
  await expect(popup.locator('#copyStatus')).toHaveText('Скопировано: '+label);
  await popup.evaluate(()=>{
   const input=document.createElement('textarea');
   input.id='test-paste';
   document.body.append(input);
   input.focus();
  });
  const pasted=popup.locator('#test-paste');
  await pasted.press('Control+v');
  await expect(pasted).toHaveValue(value);
  await pasted.evaluate(input=>input.remove());
 }

 await copyAndPaste(order.label,code);
 await popup.getByRole('button',{name:'Развернуть',exact:true}).click();
 await expect(popup).toHaveURL(origin+'/popup.html#call-window');
 await expect(popup.locator('#calls')).toContainText(phone);
 await expect(popup.locator('#calls')).not.toContainText(code);
 const expanded = await size();
 assert.ok(expanded.width>compact.width&&expanded.height>compact.height,
  'Expanded bounds must exceed compact bounds: '+JSON.stringify({compact,expanded}));
 await copyAndPaste('Номер телефона',phone);

 await popup.getByRole('button',{name:'Свернуть',exact:true}).click();
 await expect(popup).toHaveURL(origin+'/popup.html#call-window-mini');
 await expect(popup.locator('#calls')).toContainText(code);
 await expect.poll(size).toEqual(compact);
 console.log('PASS: Both modes copied exact values, including leading zeroes, and the window returned to its compact size');
 console.log('Chromium window sizes: '+JSON.stringify({compact,expanded}));

 const closed=popup.waitForEvent('close',{timeout:10000});
 await popup.getByRole('button',{name:'Скрыть',exact:true}).click();
 await closed;
 const saved=await worker.evaluate(async()=>{
  const {calls}=await chrome.storage.session.get('calls');
  return calls?.map(call=>call.id);
 });
 assert.deepEqual(saved,['chromium-smoke']);
 console.log('PASS: Hiding closed the popup and retained the call card');
} finally {
 if (context) await context.close();
 for (const peer of gateway.clients) peer.terminate();
 await new Promise(resolve=>gateway.close(resolve));
 await rm(profile,{force:true,recursive:true});
}
