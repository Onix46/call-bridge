import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {X509Certificate,createPrivateKey} from 'node:crypto';
import {eligibleIp,prepareLocalCertificate} from './local-certificate.mjs';
test('only assigned private IPv4 addresses',()=>{const n={lan:[{address:'192.168.1.7',internal:false},{address:'8.8.8.8',internal:false}]};assert.equal(eligibleIp('192.168.1.7',n),true);for(const ip of ['8.8.8.8','192.168.1.8','127.0.0.1','172.32.0.1','192.168.1.7/24'])assert.equal(eligibleIp(ip,n),false);});
test('certificate matches private key, IP and local CA; existing files untouched',()=>{const d=mkdtempSync(join(tmpdir(),'cb-tls-'));try{const n={lan:[{address:'192.168.1.7',internal:false}]};const fp=prepareLocalCertificate(d,'192.168.1.7',n);const c=new X509Certificate(readFileSync(join(d,'tls-cert.pem'))),r=new X509Certificate(readFileSync(join(d,'callbridge-ca.cer')));const k=readFileSync(join(d,'tls-key.pem'));assert.equal(r.fingerprint256,fp);assert.equal(r.ca,true);assert.ok(c.checkIP('192.168.1.7'));assert.equal(c.checkIP('192.168.1.8'),undefined);assert.ok(c.verify(r.publicKey));assert.ok(c.checkPrivateKey(createPrivateKey(k)));assert.throws(()=>prepareLocalCertificate(d,'192.168.1.7',n),/Existing TLS/);assert.deepEqual(readFileSync(join(d,'tls-key.pem')),k);}finally{rmSync(d,{recursive:true,force:true});}});
