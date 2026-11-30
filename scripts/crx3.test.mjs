import test from 'node:test';import assert from 'node:assert/strict';import {generateKeyPairSync} from 'node:crypto';import {packCrx,verifyCrx} from './crx3.mjs';
const {privateKey}=generateKeyPairSync('rsa',{modulusLength:2048,privateKeyEncoding:{type:'pkcs8',format:'pem'},publicKeyEncoding:{type:'spki',format:'pem'}});
const zip=Buffer.from('504b030400010203','hex');
test('CRX3 envelope and signature',()=>{const c=packCrx(zip,privateKey);assert.equal(c.subarray(0,4).toString(),'Cr24');assert.equal(c.readUInt32LE(4),3);assert.ok(verifyCrx(c));assert.deepEqual(c.subarray(12+c.readUInt32LE(8)),zip);});
test('reject tampering',()=>{const c=packCrx(zip,privateKey);c[c.length-1]^=1;assert.equal(verifyCrx(c),false);});
test('reject malformed input',()=>{assert.throws(()=>packCrx(Buffer.from('bad'),privateKey));assert.equal(verifyCrx(Buffer.from('bad')),false);});
