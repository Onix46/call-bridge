import test from 'node:test';import assert from 'node:assert/strict';import {generateKeyPairSync,sign} from 'node:crypto';import {createLicenseClient,seatId} from './license-client.mjs';
test('renewal sends only seat id and stops on denial',async()=>{const {privateKey,publicKey}=generateKeyPairSync('ed25519');let denied=false,time=1000;const c=createLicenseClient({endpoint:'https://example.invalid/v1/lease',installation:'i',token:'test',publicKey:publicKey.export({type:'spki',format:'pem'})},{now:()=>time,request:async(u,o)=>{assert.deepEqual(JSON.parse(o.body),{seat:seatId('w1')});if(denied)return {status:403,ok:false};const b=Buffer.from(JSON.stringify({v:1,aud:'call-bridge-seat',installation:'i',seat:seatId('w1'),iat:time,exp:time+3600}));return {ok:true,json:async()=>({payload:b.toString('base64'),signature:sign(null,b,privateKey).toString('base64')})};}});assert.equal(await c.renew('w1'),true);assert.equal(c.valid('w1'),true);assert.equal(c.valid('w2'),false);denied=true;assert.equal(await c.renew('w1'),false);assert.equal(c.valid('w1'),false);});
test('reject plaintext license endpoint',()=>assert.throws(()=>createLicenseClient({endpoint:'http://example.invalid/v1/lease'})));

test('account identity comes from the authenticated installation on the license origin', async () => {
 const settings = {endpoint: 'https://example.invalid/v1/lease', token: 'test'};
 const client = createLicenseClient(settings, {request: async (url, options) => {
  assert.equal(url, 'https://example.invalid/v1/installation/account');
  assert.equal(options.method, 'GET');
  assert.equal(options.redirect, 'error');
  assert.deepEqual(options.headers, {Authorization: 'Bearer test'});
  assert.equal(options.body, undefined);
  return {ok: true, json: async () => ({email: 'pilot@example.invalid'})};
 }});
 assert.equal(await client.accountEmail(), 'pilot@example.invalid');

 const offline = createLicenseClient(settings, {request: async () => { throw Error('offline'); }});
 assert.equal(await offline.accountEmail(), null);
 const legacyServer = createLicenseClient(settings, {request: async () => ({ok: false, status: 404})});
 assert.equal(await legacyServer.accountEmail(), null);
});
