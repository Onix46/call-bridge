import test from 'node:test';import assert from 'node:assert/strict';import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';import {tmpdir} from 'node:os';import {join} from 'node:path';import {launchEnvironment} from './windows-launch.mjs';
test('launcher resets inherited unsafe settings and uses explicit validated LAN only',()=>{const d=mkdtempSync(join(tmpdir(),'cb-launch-'));try{const base={CALL_BRIDGE_BIND:'0.0.0.0',CALL_BRIDGE_UNSAFE_TEST_ONLY:'1',CALL_BRIDGE_DISCOVERY:'1'};assert.equal(launchEnvironment(d,base).CALL_BRIDGE_BIND,'127.0.0.1');assert.equal(launchEnvironment(d,base).CALL_BRIDGE_UNSAFE_TEST_ONLY,'');writeFileSync(join(d,'lan-enabled.json'),'{"address":"192.168.1.2"}');assert.equal(launchEnvironment(d,base,()=>{throw Error()}).CALL_BRIDGE_BIND,'127.0.0.1');const e=launchEnvironment(d,base,(_,a)=>a);assert.equal(e.CALL_BRIDGE_BIND,'192.168.1.2');assert.equal(e.CALL_BRIDGE_DISCOVERY,'');assert.equal(e.CALL_BRIDGE_TLS_KEY,join(d,'tls-key.pem'));}finally{rmSync(d,{recursive:true,force:true});}});

test('after moving to another address the gateway uses its matching TLS directory', () => {
 const data = mkdtempSync(join(tmpdir(), 'cb-move-'));
 try {
  const address = '192.168.0.112';
  const directory = join(data, 'network-' + address);
  writeFileSync(join(data, 'lan-enabled.json'), JSON.stringify({address, tlsLayout:'per-address'}));
  const env = launchEnvironment(data, {}, (actualDirectory, actualAddress) => {
   assert.equal(actualDirectory, directory);
   assert.equal(actualAddress, address);
   return actualAddress;
  });
  assert.equal(env.CALL_BRIDGE_BIND, address);
  assert.equal(env.CALL_BRIDGE_TLS_CERT, join(directory, 'tls-cert.pem'));
  assert.equal(env.CALL_BRIDGE_TLS_KEY, join(directory, 'tls-key.pem'));
 } finally {
  rmSync(data, {recursive:true, force:true});
 }
});
