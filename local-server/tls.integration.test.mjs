import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import https from 'node:https';
import {createTransport} from './transport.mjs';
test('real HTTPS verifies trust and IP; readiness reflects active certificate', {skip:process.env.CB_TEST_OPENSSL!=='1'},async()=>{
 const d=mkdtempSync(join(tmpdir(),'cb-tls-'));let server;
 try{
 const cert=join(d,'cert.pem'),key=join(d,'key.pem');
 execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-days','1','-subj','/CN=127.0.0.1','-addext','subjectAltName=IP:127.0.0.1','-keyout',key,'-out',cert],{stdio:'ignore'});
 const ca=readFileSync(cert);
 const t=createTransport((req,res)=>{res.end('ok');},{CALL_BRIDGE_TLS_CERT:cert,CALL_BRIDGE_TLS_KEY:key,CALL_BRIDGE_BIND:'127.0.0.1'});server=t.server;
 await new Promise((ok,fail)=>{server.once('error',fail);server.listen(0,'127.0.0.1',ok);});
 const request=options=>new Promise((ok,fail)=>{const r=https.get({hostname:'127.0.0.1',port:server.address().port,...options},res=>{res.resume();res.on('end',()=>ok(res.statusCode));});r.on('error',fail);});
 assert.equal(await request({ca}),200);
 await assert.rejects(request({}),/self.signed|certificate/i);
 await assert.rejects(request({ca,servername:'wrong.invalid'}),/not in|does not match|altname/i);
 const before=t.tlsStatus(['https://127.0.0.1:8765','https://192.168.1.1:8765']);assert.deepEqual(before.addresses,['https://127.0.0.1:8765']);
 writeFileSync(cert,'invalid replacement');assert.deepEqual(t.tlsStatus(['https://127.0.0.1:8765']),before);
 assert.equal(await request({ca}),200);
 }finally{if(server)await new Promise(ok=>server.close(ok));rmSync(d,{recursive:true,force:true});}
});
