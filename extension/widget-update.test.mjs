import test from 'node:test';
import assert from 'node:assert/strict';
import {checkWidgetUpdate,pilotWidgetDownloads} from './widget.mjs';

const failNetwork=()=>{throw Error('The pilot site must not be used by the browser channel');};
const browser=(installType,requestUpdateCheck)=>({
 management:{getSelf:async()=>({installType})},
 runtime:{requestUpdateCheck}
});

test('store and managed installations use the browser update channel',async()=>{
 for(const type of ['normal','admin']){
  const api=browser(type,async()=>({status:'update_available',version:'0.60.1.1'}));
  assert.deepEqual(await checkWidgetUpdate(api,'0.59.9',{request:failNetwork}),{state:'update',version:'0.60.1.1'});
 }
});

test('the browser can report no update, a throttle, or an older staged version',async()=>{
 for(const [result,state] of [
  [{status:'no_update'},'latest'],
  [{status:'throttled'},'throttled'],
  [{status:'update_available',version:'0.52.0'},'latest'],
 ]){
  assert.deepEqual(await checkWidgetUpdate(browser('normal',async()=>result),'0.53.0',{request:failNetwork}),{state});
 }
});

test('unpacked widget checks only public version data and keeps the fixed downloads link',async()=>{
 const api=browser('development',()=>{throw Error('Unpacked extensions must not use the browser channel');});
 const request=async(url,options)=>{
  assert.equal(url,'https://xn--80ab3bgmd.xn--p1ai/v1/widget-version');
  assert.equal(options.credentials,'omit');
  assert.equal(options.redirect,'error');
  assert.equal(options.referrerPolicy,'no-referrer');
  assert.equal(options.body,undefined);
  assert.equal(options.headers,undefined);
  return Response.json({version:'0.53.10',url:'https://example.invalid/'});
 };
 assert.deepEqual(await checkWidgetUpdate(api,'0.53.9',{request}),{state:'pilot-update',version:'0.53.10'});
 assert.equal(pilotWidgetDownloads,'https://xn--80ab3bgmd.xn--p1ai/account/start#widget');
 assert.deepEqual(await checkWidgetUpdate(api,'0.53.10',{request}),{state:'pilot-latest'});
});

test('unpublished, unreachable and malformed pilot responses cannot start an update',async()=>{
 const api=browser('development');
 for(const status of [404,503]){
  assert.deepEqual(await checkWidgetUpdate(api,'0.53.0',{request:async()=>new Response(null,{status})}),{state:'pilot-unavailable'});
 }
 await assert.rejects(checkWidgetUpdate(api,'0.53.0',{request:async()=>Response.json({version:'invalid'})}),/version/);
 await assert.rejects(checkWidgetUpdate(api,'0.53.0',{request:async()=>new Response(null,{status:500})}),/unavailable/);
});
