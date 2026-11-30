import test from 'node:test';import assert from 'node:assert/strict';import {pairingStore} from './pairing.mjs';
const phone={id:'p',token:'a'.repeat(64)},seat={id:'w',token:'b'.repeat(64)},config={phones:[phone],workstations:[seat]};
test('one use, role bound',()=>{const p=pairingStore(),{code}=p.issue('phones',phone);assert.equal(p.consume(code,'workstations',config),null);assert.deepEqual(p.consume(code,'phones',config),{token:phone.token});assert.equal(p.consume(code,'phones',config),null);});
test('expires',()=>{let time=0;const p=pairingStore({now:()=>time,ttl:1000});const {code}=p.issue('phones',phone);time=1000;assert.equal(p.consume(code,'phones',config),null);});
test('new code replaces old; revocation invalidates',()=>{const p=pairingStore(),a=p.issue('phones',phone),b=p.issue('phones',phone);assert.equal(p.consume(a.code,'phones',config),null);assert.equal(p.consume(b.code,'phones',{...config,phones:[{...phone,enabled:false}]}),null);});
test('configuration changes clear pending codes',()=>{const p=pairingStore(),{code}=p.issue('workstations',seat);p.invalidate();assert.equal(p.consume(code,'workstations',config),null);});
