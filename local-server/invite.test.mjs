import test from 'node:test';import assert from 'node:assert/strict';import {phoneInvite} from './invite.mjs';
const code='a'.repeat(32);
test('invite contains only HTTPS address and disposable phone code',()=>assert.deepEqual(JSON.parse(phoneInvite('https://192.168.1.8:8765',code)),{v:1,kind:'phones',address:'https://192.168.1.8:8765',code}));
test('reject insecure or ambiguous addresses and invalid codes',()=>{for(const a of ['http://192.168.1.8','https://user:pass@example.org','https://example.org/path','https://example.org/?x=1','https://example.org/#x'])assert.throws(()=>phoneInvite(a,code));assert.throws(()=>phoneInvite('https://example.org','bad'));});
