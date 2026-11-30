import test from 'node:test';import assert from 'node:assert/strict';import {inspectTls,readTlsStatus} from './tls-status.mjs';
test('missing TLS does not expose addresses',()=>assert.deepEqual(readTlsStatus(null,null,['https://192.168.1.8:8765']),{ok:false,reason:'Сертификат еще не настроен',addresses:[]}));
test('malformed credentials fail closed without echoing secrets',()=>{const r=inspectTls('invalid-cert','private-secret',['https://192.168.1.8:8765']);assert.equal(r.ok,false);assert.deepEqual(r.addresses,[]);assert.ok(!JSON.stringify(r).includes('private-secret'));});
