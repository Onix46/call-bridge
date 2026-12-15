import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {X509Certificate,createPrivateKey} from 'node:crypto';
import {validatedLocalRoot} from './check-network.mjs';
import {readMatchingRoot} from './transport.mjs';
import {eligibleIp,prepareLocalCertificate} from './local-certificate.mjs';
test('only assigned private IPv4 addresses',()=>{const n={lan:[{address:'192.168.1.7',internal:false},{address:'8.8.8.8',internal:false}]};assert.equal(eligibleIp('192.168.1.7',n),true);for(const ip of ['8.8.8.8','192.168.1.8','127.0.0.1','172.32.0.1','192.168.1.7/24'])assert.equal(eligibleIp(ip,n),false);});
test('certificate matches private key, IP and local CA; existing files untouched',()=>{const d=mkdtempSync(join(tmpdir(),'cb-tls-'));try{const n={lan:[{address:'192.168.1.7',internal:false}]};const fp=prepareLocalCertificate(d,'192.168.1.7',n);const c=new X509Certificate(readFileSync(join(d,'tls-cert.pem'))),r=new X509Certificate(readFileSync(join(d,'callbridge-ca.cer')));const k=readFileSync(join(d,'tls-key.pem'));assert.equal(r.fingerprint256,fp);assert.deepEqual(validatedLocalRoot(d,'192.168.1.7',n).raw,r.raw);assert.throws(()=>validatedLocalRoot(d,'192.168.1.8',n),/Private LAN address/);assert.deepEqual(readMatchingRoot(c,join(d,'callbridge-ca.cer')).raw,r.raw);assert.equal(readMatchingRoot(c,join(d,'tls-cert.pem')),null);assert.equal(readMatchingRoot(c,join(d,'callbridge-ca.cer'),Date.parse(r.validTo)),null);assert.equal(r.ca,true);assert.ok(c.checkIP('192.168.1.7'));assert.equal(c.checkIP('192.168.1.8'),undefined);assert.ok(c.verify(r.publicKey));assert.ok(c.checkPrivateKey(createPrivateKey(k)));assert.throws(()=>prepareLocalCertificate(d,'192.168.1.7',n),/Existing TLS/);assert.deepEqual(readFileSync(join(d,'tls-key.pem')),k);writeFileSync(join(d,'callbridge-ca.cer'),c.raw);assert.throws(()=>validatedLocalRoot(d,'192.168.1.7',n),/Missing matching Call Bridge local CA/);}finally{rmSync(d,{recursive:true,force:true});}});

test('address change keeps the old TLS files and serves the CA for the new address', async () => {
 const {launchEnvironment} = await import('./windows-launch.mjs');
 const {createTransport} = await import('./transport.mjs');
 const {validatedLanAddress} = await import('./check-network.mjs');
 const data = mkdtempSync(join(tmpdir(), 'cb-migrate-'));
 try {
  const previous = '192.168.0.111';
  const address = '192.168.0.112';
  const adapter = ip => ({lan:[{address:ip, internal:false}]});
  const oldFingerprint = prepareLocalCertificate(data, previous, adapter(previous));
  const next = join(data, 'network-' + address);
  const fingerprint = prepareLocalCertificate(next, address, adapter(address));
  writeFileSync(join(data, 'lan-enabled.json'), JSON.stringify({address, tlsLayout:'per-address'}));
  const env = launchEnvironment(data, {}, (dir, ip) => validatedLanAddress(dir, ip, adapter(address)));
  const transport = createTransport(() => {}, env);
  assert.equal(transport.bind, address);
  assert.equal(transport.trustCertificate().fingerprint256, fingerprint);
  assert.equal(validatedLocalRoot(data, previous, adapter(previous)).fingerprint256, oldFingerprint);
 } finally {
  rmSync(data, {recursive:true, force:true});
 }
});
