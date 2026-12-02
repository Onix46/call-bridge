import test from 'node:test';import assert from 'node:assert/strict';import {spawn} from 'node:child_process';import {mkdtemp,readFile,writeFile,rm} from 'node:fs/promises';import {tmpdir} from 'node:os';import {join} from 'node:path';import {fileURLToPath} from 'node:url';import {once} from 'node:events';import WebSocket from 'ws';import ExcelJS from 'exceljs';
const pause=ms=>new Promise(r=>setTimeout(r,ms));
async function until(fn){for(let i=0;i<100;i++){if(fn())return;await pause(30);}throw Error('Timeout');}
test('local gateway: fanout, isolation, Excel, deduplication, live revoke',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'callbridge-test-'));const device=(id,ch)=>({id,name:id,token:ch.repeat(64)});
 const p1=device('p1','a'),p2=device('p2','b'),w1=device('w1','c'),w2=device('w2','d'),w3=device('w3','e');
 const config={phones:[p1,p2],workstations:[w1,w2,w3],routes:[{phone:'p1',workstation:'w1'},{phone:'p1',workstation:'w2'},{phone:'p2',workstation:'w1'}]};
 const configPath=join(dir,'local-config.json'), excelPath=join(dir,'clients.xlsx');
 await writeFile(configPath,JSON.stringify(config));
 const book=new ExcelJS.Workbook(),sheet=book.addWorksheet('Clients');sheet.addRow(['phone','name','company','note','manager']);sheet.addRow(['89000000000','Demo','Demo company','Test','Manager']);await book.xlsx.writeFile(excelPath);
 const child=spawn(process.execPath,[fileURLToPath(new URL('./server.mjs',import.meta.url))],{cwd:dir,env:{...process.env,CALL_BRIDGE_UNSAFE_TEST_ONLY:'1',CALL_BRIDGE_BIND:'127.0.0.1',CALL_BRIDGE_TLS_CERT:'',CALL_BRIDGE_TLS_KEY:''},stdio:['ignore','pipe','pipe']});
 const clients=[];let output='';child.stdout.on('data',d=>output+=d);child.stderr.on('data',d=>output+=d);
 t.after(async()=>{for(const s of clients)s.terminate();if(child.exitCode===null){const ended=once(child,'exit');child.kill();await ended;}await rm(dir,{recursive:true,force:true});});
 await until(()=>output.includes('127.0.0.1:8766/#'));const secret=output.match(/8766\/#([a-f0-9]{64})/)[1];
 async function connect(w){const s=new WebSocket('ws://127.0.0.1:8765/ws');clients.push(s);const events=[];s.on('message',d=>events.push(JSON.parse(d)));await once(s,'open');s.send(w.token);await until(()=>events.some(e=>e.type==='ready'));return {s,events};}
 const a=await connect(w1),b=await connect(w2),c=await connect(w3);
 const event={id:'event1',phone:'+79000000000',time:Date.now()};
 const post=(token,data)=>fetch('http://127.0.0.1:8765/call',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(data)});
 assert.equal((await post(w1.token,event)).status,401);
 assert.equal((await post(p1.token,event)).status,200);await until(()=>a.events.length===2&&b.events.length===2);assert.equal(a.events[1].clients[0].manager,'Manager');
 assert.equal((await (await post(p1.token,event)).json()).duplicate,true);
 assert.equal((await post(p2.token,{...event,id:'event2'})).status,200);await until(()=>a.events.length===3);await pause(100);assert.equal(b.events.length,2);assert.equal(c.events.length,1);
 const panel=await fetch('http://127.0.0.1:8766/');
 assert.equal(panel.headers.get('referrer-policy'),'same-origin');
 assert.equal(panel.headers.get('cache-control'),'no-store');
 const admin=(path,body,headers={})=>fetch('http://127.0.0.1:8766'+path,{
  method:'POST',headers:{Origin:'http://127.0.0.1:8766',Authorization:'Bearer '+secret,'Content-Type':'application/json',...headers},body
 });
 const oldExcel=await readFile(excelPath);
 const upload=body=>admin('/import-excel',body,{'Content-Type':'application/octet-stream'});
 const trust=await admin('/trust-certificate','{}');assert.equal(trust.status,404,await trust.text());
 assert.equal((await fetch('http://127.0.0.1:8766/import-excel',{method:'POST',body:'invalid'})).status,403);
 assert.equal((await admin('/import-excel','{}')).status,415);
 assert.equal((await upload(Buffer.alloc(8*1024*1024+1))).status,413);
 assert.equal((await upload(Buffer.from('invalid'))).status,400);
 assert.deepEqual(await readFile(excelPath),oldExcel);
 sheet.getRow(2).getCell(5).value='New manager';
 sheet.addRow(['+79000000000','Second match']);
 const replacement=Buffer.from(await book.xlsx.writeBuffer());
 assert.deepEqual(await (await upload(replacement)).json(),{loaded:true,count:1,error:false});
 assert.deepEqual(await readFile(excelPath),replacement);
 assert.deepEqual(JSON.parse(await readFile(configPath,'utf8')),config);
 assert.equal((await upload(Buffer.from('invalid'))).status,400);
 assert.deepEqual(await readFile(excelPath),replacement);
 assert.equal((await post(p1.token,{...event,id:'after-import'})).status,200);
 await until(()=>a.events.length===4&&b.events.length===3);
 assert.deepEqual(a.events[3].clients.map(client=>client.name),['Demo','Second match']);
 assert.equal(a.events[3].clients[0].manager,'New manager');
 const testCall=await admin('/test-call','{}');
 assert.equal(testCall.status,200);
 assert.deepEqual(await testCall.json(),{count:3});
 await until(()=>a.events.length===5&&b.events.length===4&&c.events.length===2);
 assert.equal(a.events[4].source,'Проверка Call Bridge');
 assert.deepEqual(a.events[4].clients,[]);
 assert.equal((await admin('/test-call','{}',{Authorization:''})).status,403);
 const change=await fetch('http://127.0.0.1:8766/change',{method:'POST',headers:{Origin:'http://127.0.0.1:8766',Authorization:'Bearer '+secret,'Content-Type':'application/json'},body:JSON.stringify({op:'rotate',kind:'workstations',id:w1.id})});assert.equal(change.status,200);await until(()=>a.s.readyState===WebSocket.CLOSED);
 assert.equal((await fetch('http://127.0.0.1:8766/config',{method:'POST'})).status,403);
});
