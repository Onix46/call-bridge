import test from 'node:test';import assert from 'node:assert/strict';import {createTransport} from './transport.mjs';
test('LAN refuses unencrypted transport',()=>assert.throws(()=>createTransport(()=>{},{CALL_BRIDGE_BIND:'0.0.0.0'}),/TLS required/));
test('default is loopback',()=>{const t=createTransport(()=>{},{});assert.equal(t.bind,'127.0.0.1');assert.equal(t.secure,false);});
test('partial TLS configuration refused',()=>assert.throws(()=>createTransport(()=>{},{CALL_BRIDGE_TLS_CERT:'x'})));
test('explicit isolated test override',()=>assert.equal(createTransport(()=>{},{CALL_BRIDGE_BIND:'0.0.0.0',CALL_BRIDGE_UNSAFE_TEST_ONLY:'1'}).secure,false));
