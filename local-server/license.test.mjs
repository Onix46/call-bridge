import test from 'node:test';import assert from 'node:assert/strict';import {generateKeyPairSync,sign} from 'node:crypto';import {verifyLease} from './license.mjs';
const {privateKey,publicKey}=generateKeyPairSync('ed25519');const context={publicKey:publicKey.export({type:'spki',format:'pem'}),installation:'i',seat:'s',now:1000};
const payload={v:1,aud:'call-bridge-seat',installation:'i',seat:'s',iat:900,exp:1100};
function envelope(p){const b=Buffer.from(JSON.stringify(p));return {payload:b.toString('base64'),signature:sign(null,b,privateKey).toString('base64')};}
test('valid signature and seat',()=>assert.equal(verifyLease(envelope(payload),context),true));
test('expired',()=>assert.equal(verifyLease(envelope(payload),{...context,now:1100}),false));
test('another seat or installation',()=>{assert.equal(verifyLease(envelope(payload),{...context,seat:'x'}),false);assert.equal(verifyLease(envelope(payload),{...context,installation:'x'}),false);});
test('tampering rejected',()=>{const e=envelope(payload);e.payload=Buffer.from(JSON.stringify({...payload,exp:9999})).toString('base64');assert.equal(verifyLease(e,context),false);});
test('excessive lease rejected',()=>assert.equal(verifyLease(envelope({...payload,exp:999999}),context),false));
