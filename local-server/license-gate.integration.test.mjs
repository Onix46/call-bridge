import test from 'node:test';import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';import {mkdtemp,writeFile,rm} from 'node:fs/promises';import {tmpdir} from 'node:os';import {join} from 'node:path';import {fileURLToPath} from 'node:url';import {once} from 'node:events';import WebSocket from 'ws';
test('unactivated gateway denies browser authorization by default',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'cb-gate-'));const token='a'.repeat(64);
 await writeFile(join(dir,'local-config.json'),JSON.stringify({phones:[],workstations:[{id:'w',name:'Demo',token}],routes:[]}));
 const child=spawn(process.execPath,[fileURLToPath(new URL('./server.mjs',import.meta.url))],{cwd:dir,env:{...process.env,CALL_BRIDGE_BIND:'127.0.0.1',CALL_BRIDGE_UNSAFE_TEST_ONLY:'0',CALL_BRIDGE_TLS_CERT:'',CALL_BRIDGE_TLS_KEY:''},stdio:['ignore','pipe','pipe']});
 let output='';child.stdout.on('data',d=>output+=d);child.stderr.on('data',d=>output+=d);
 t.after(async()=>{if(child.exitCode===null){const ended=once(child,'exit');child.kill();await ended;}await rm(dir,{recursive:true,force:true});});
 for(let i=0;i<100&&!output.includes('127.0.0.1:8766/#');i++)await new Promise(r=>setTimeout(r,50));
 assert.match(output,/127\.0\.0\.1:8766\/#/);
 const ws=new WebSocket('ws://127.0.0.1:8765/ws');t.after(()=>ws.terminate());await once(ws,'open');const closed=once(ws,'close');ws.send(token);const [code]=await closed;assert.equal(code,1008);
});
