import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync, randomBytes, randomUUID, sign} from 'node:crypto';
import {execFileSync, spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import https from 'node:https';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {fileURLToPath} from 'node:url';
import WebSocket from 'ws';

async function waitFor(get, description, timeout=5000) {
 const end = Date.now()+timeout;
 while (Date.now()<end) {
  const value = get();
  if (value) return value;
  await delay(50);
 }
 throw Error('Timed out waiting for '+description);
}

test('licensed gateway reports onboarding, signs out and connects a different account', {
 skip:process.env.CB_TEST_OPENSSL!=='1', timeout:45000
}, async t=>{
 const directory = await mkdtemp(join(tmpdir(),'cb-onboarding-'));
 const keyPath = join(directory,'key.pem'), certPath = join(directory,'cert.pem');
 let gateway, authority;
 const widgets = [];
 t.after(async()=>{
  for (const widget of widgets) widget.terminate();
  if (gateway?.exitCode===null && gateway.signalCode===null) {
   const closed = once(gateway,'exit');
   gateway.kill();
   await closed;
  }
  if (authority?.listening) await new Promise(resolve=>authority.close(resolve));
  await rm(directory,{force:true,recursive:true});
 });
 execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-days','1',
  '-subj','/CN=127.0.0.1','-addext','subjectAltName=IP:127.0.0.1',
  '-keyout',keyPath,'-out',certPath],{stdio:'ignore'});
 const [key,cert] = await Promise.all([readFile(keyPath),readFile(certPath)]);
 const {publicKey,privateKey} = generateKeyPairSync('ed25519');
 const installation = randomUUID(), token = randomBytes(32).toString('hex');
 const nextInstallation = randomUUID(), nextToken = randomBytes(32).toString('hex');
 let deviceCredentials = {installation,token};
 const reports = [], requests = [];
 authority = https.createServer({key,cert},async (req,res)=>{
  let raw = '';
  for await (const chunk of req) raw += chunk;
  const body = raw ? JSON.parse(raw) : null;
  requests.push([req.url,body]);
  const reply = (status,response)=>{
   res.writeHead(status,{'Content-Type':'application/json'});
   res.end(JSON.stringify(response));
  };
  if (req.url==='/v1/device/start') return reply(200,{id:'1'.repeat(64)});
  if (req.url==='/v1/device/poll') return reply(200,deviceCredentials);
  const oldAccount = req.headers.authorization==='Bearer '+token;
  const newAccount = req.headers.authorization==='Bearer '+nextToken;
  if (!oldAccount && !newAccount) return reply(403,{});
  if (req.url==='/v1/installation/account')
   return reply(200,{email:oldAccount ? 'old@example.invalid' : 'new@example.invalid'});
  if (req.url==='/v1/onboarding') {
   reports.push(body);
   return reply(200,{ok:true});
  }
  if (req.url==='/v1/lease') {
   const now = Math.floor(Date.now()/1000);
   const payload = Buffer.from(JSON.stringify({
    v:1,aud:'call-bridge-seat',installation:oldAccount ? installation : nextInstallation,
    seat:body.seat,iat:now,exp:now+60
   }));
   return reply(200,{payload:payload.toString('base64'),signature:sign(null,payload,privateKey).toString('base64')});
  }
  reply(404,{});
 });
 authority.listen(0,'127.0.0.1');
 await once(authority,'listening');
 const authorityOrigin = 'https://127.0.0.1:'+authority.address().port;
 await Promise.all([
  writeFile(join(directory,'license-authority.json'),JSON.stringify({
   endpoint:authorityOrigin+'/v1/lease',publicKey:publicKey.export({type:'spki',format:'pem'})
  })),
  writeFile(join(directory,'local-config.json'),JSON.stringify({phones:[],workstations:[],routes:[]}))
 ]);
 gateway = spawn(process.execPath,[fileURLToPath(new URL('./server.mjs',import.meta.url))],{
  cwd:directory,stdio:['ignore','pipe','pipe'],env:{...process.env,NODE_EXTRA_CA_CERTS:certPath,
   CALL_BRIDGE_BIND:'127.0.0.1',CALL_BRIDGE_UNSAFE_TEST_ONLY:'0',
   CALL_BRIDGE_DISCOVERY:'0',CALL_BRIDGE_TLS_CERT:certPath,CALL_BRIDGE_TLS_KEY:keyPath}
 });
 let output = '';
 gateway.stdout.on('data',data=>{output+=data;});
 const [,secret] = await waitFor(()=>output.match(/8766\/#([a-f0-9]{64})/),'admin API');
 const origin = 'http://127.0.0.1:8766';
 const local = (path,body={})=>fetch(origin+path,{
  method:'POST',headers:{Origin:origin,Authorization:'Bearer '+secret,'Content-Type':'application/json'},
  body:JSON.stringify(body),signal:AbortSignal.timeout(5000)
 });
 async function result(path,body) {
  const response = await local(path,body);
  assert.equal(response.status,200,path);
  return response.json();
 }
 function securePost(path,body,bearer='') {
  return new Promise((resolve,reject)=>{
   const request = https.request('https://127.0.0.1:8765'+path,{ca:cert,method:'POST',
    headers:{'Content-Type':'application/json',Authorization:'Bearer '+bearer}},response=>{
    let raw = '';
    response.on('data',data=>{raw+=data;});
    response.on('end',()=>resolve({status:response.statusCode,body:JSON.parse(raw)}));
    response.on('error',reject);
   });
   request.setTimeout(5000,()=>request.destroy(Error('HTTPS request timed out')));
   request.on('error',reject);
   request.end(JSON.stringify(body));
  });
 }
 assert.deepEqual(reports,[]);
 const activation = await result('/device-start');
 assert.match(activation.url,/\/device\?id=1{64}$/);
 assert.deepEqual(await result('/device-poll'),{activated:true});
 const blank = await waitFor(()=>reports[0],'initial gateway report');
 assert.deepEqual(blank,{workstation:0,widget:0,phone:0,route:0,test:0});

 const {workstations:[seat]} = await result('/change',{op:'add',kind:'workstations',name:'Private workstation'});
 const {workstations:[,extraSeat]} = await result('/change',{op:'add',kind:'workstations',name:'Private extra workstation'});
 const {phones:[phone]} = await result('/change',{op:'add',kind:'phones',name:'Private phone'});
 async function pair(kind,id) {
  const {code} = await result('/pair-code',{kind,id});
  const response = await securePost('/pair',{kind,code});
  assert.equal(response.status,200);
  return response.body.token;
 }
 assert.deepEqual((await result('/setup-status')).connectedWorkstationIds, []);
 const seatToken = await pair('workstations',seat.id);
 const extraSeatToken = await pair('workstations',extraSeat.id);
 const phoneToken = await pair('phones',phone.id);
 async function connect(token) {
  const messages = [];
  const widget = new WebSocket('wss://127.0.0.1:8765/ws',{ca:cert});
  widgets.push(widget);
  widget.on('message',message=>messages.push(JSON.parse(message)));
  await once(widget,'open');
  widget.send(token);
  await waitFor(()=>messages.find(message=>message.type==='ready'),'licensed widget');
  return {widget,messages};
 }
 const {widget,messages} = await connect(seatToken);
 assert.deepEqual((await result('/setup-status')).connectedWorkstationIds,[seat.id]);
 const extra = await connect(extraSeatToken);
 const chatText='Private installation chat';
 const chatRequest=randomUUID();
 widget.send(JSON.stringify({type:'chat-send',to:extraSeat.id,text:chatText,requestId:chatRequest}));
 const storedChat=await waitFor(()=>extra.messages.find(message=>message.type==='chat-message'),'private chat');
 extra.widget.send(JSON.stringify({type:'chat-receipt',ids:[storedChat.message.id],read:true}));
 await waitFor(()=>messages.find(message=>message.type==='chat-receipts'&&message.receipts.some(receipt=>receipt.readAt)),'private chat receipt');
 async function assertReadiness(connectedPhones,routeReady,testConfirmed) {
  const state = await result('/setup-status');
  assert.equal(state.connectedSeats,2);
  assert.deepEqual([...state.connectedWorkstationIds].sort(), [seat.id,extraSeat.id].sort());
  assert.deepEqual({connectedPhones:state.connectedPhones,routeReady:state.routeReady,testConfirmed:state.testConfirmed},
   {connectedPhones,routeReady,testConfirmed});
 }
 await assertReadiness(0,false,false);
 assert.equal((await local('/onboarding-test-call')).status,409);
 assert.equal((await securePost('/phone-presence',{},seatToken)).status,401);
 assert.equal((await securePost('/phone-presence',{},phoneToken)).status,200);
 assert.equal((await local('/onboarding-test-call')).status,409);
 await assertReadiness(1,false,false);
 await result('/change',{op:'routes',routes:[{phone:phone.id,workstation:seat.id}]});
 await assertReadiness(1,true,false);
 assert.deepEqual(await result('/test-call'),{count:2});
 const preview = await waitFor(()=>messages.find(message=>message.type==='call'),'widget-only test');
 widget.send('received:'+preview.id);
 assert.deepEqual(await result('/onboarding-test-call'),{count:1});
 const call = await waitFor(()=>messages.find(message=>message.type==='call'&&message.id!==preview.id),'routed call');
 widget.send('received:'+preview.id);
 extra.widget.send('received:'+call.id);
 const beforeReceipt = await waitFor(()=>reports.find(report=>report.route),'route report',13000);
 assert.ok(beforeReceipt.workstation&&beforeReceipt.widget&&beforeReceipt.phone);
 assert.equal(beforeReceipt.test,0);
 assert.deepEqual(extra.messages.filter(message=>message.type==='call').map(message=>message.id),[preview.id]);
 widget.send('received:'+call.id);
 const completed = await waitFor(()=>reports.find(report=>report.test),'confirmed call report',13000);
 await assertReadiness(1,true,true);
 assert.equal(completed.route,beforeReceipt.route);
 assert.deepEqual(Object.keys(completed),Object.keys(blank));
 const permits = requests.filter(([path])=>path==='/v1/lease').map(([,body])=>body);
 assert.equal(permits.length,2);
 for (const permit of permits) {
  assert.deepEqual(Object.keys(permit),['seat']);
  assert.ok(permit.seat!==seat.id&&permit.seat!==extraSeat.id);
 }

 assert.equal((await result('/license-status')).accountEmail,'old@example.invalid');
 const unauthorized = await fetch(origin+'/license-logout',{
  method:'POST', headers:{Origin:origin}, signal:AbortSignal.timeout(5000)
 });
 assert.equal(unauthorized.status,403);
 assert.equal((await result('/license-status')).activated,true);

 const configPath = join(directory,'local-config.json');
 const previousConfig = await readFile(configPath,'utf8');
 const widgetClosed = once(widget,'close');
 const extraClosed = once(extra.widget,'close');
 assert.deepEqual(await result('/license-logout'),{activated:false});
 await Promise.all([widgetClosed,extraClosed]);
 await assert.rejects(readFile(join(directory,'license-config.json')),{code:'ENOENT'});
 assert.equal(await readFile(configPath,'utf8'),previousConfig);
 const signedOut = await result('/license-status');
 assert.equal(signedOut.activated,false);
 assert.equal(signedOut.accountEmail,null);
 assert.equal((await local('/test-call')).status,409);

 deviceCredentials = {installation:nextInstallation,token:nextToken};
 await result('/device-start');
 assert.deepEqual(await result('/device-poll'),{activated:true});
 assert.equal((await result('/license-status')).accountEmail,'new@example.invalid');
 const activeLicense=JSON.parse(await readFile(join(directory,'license-config.json'),'utf8'));
 assert.equal(activeLicense.installation,nextInstallation);
 assert.equal(await readFile(configPath,'utf8'),previousConfig);
 const reconnected = await connect(seatToken);
 const snapshot=await waitFor(()=>reconnected.messages.find(message=>message.type==='chat-history'),'new account history');
 assert.deepEqual(snapshot.messages,[]);
 const pageRequest=randomUUID();
 reconnected.widget.send(JSON.stringify({type:'chat-page',peer:extraSeat.id,requestId:pageRequest}));
 const page=await waitFor(()=>reconnected.messages.find(message=>message.requestId===pageRequest),'new account dialog');
 assert.deepEqual(page.messages,[]);
 assert.equal(page.before,null);
 const oldHistory=JSON.parse(await readFile(join(directory,'chat-data',installation,'messages.json'),'utf8'));
 assert.equal(oldHistory[0].text,chatText);
 assert.ok(oldHistory[0].readAt);
 assert.equal(JSON.stringify(requests).includes(chatText),false);
 assert.deepEqual(await result('/test-call'),{count:1});
 await waitFor(()=>reconnected.messages.some(message=>message.type==='call'),'call after switching accounts');
});
