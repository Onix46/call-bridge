import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {callControl,validCallStates} from './call-control.mjs';

test('live call commands are scoped, single-flight, state-checked and expire',()=>{
 const phone={id:'phone'},otherPhone={id:'other'};
 const id=randomUUID(),key=phone.id+':'+id,request=randomUUID();
 const event={id,state:'ringing'};
 let time=10000,phoneEnabled=true,route=true;
 const events=[];
 const control=callControl({
  publish:(source,state)=>events.push({source,...state}),
  phoneAllowed:()=>phoneEnabled,
  seatAllowed:(seat,source)=>route&&seat==='owner'&&source===phone.id,
  clock:()=>time
 });
 assert.ok(validCallStates([event]));
 assert.ok(!validCallStates([event,event]));
 assert.ok(!validCallStates([{...event,state:'unavailable'}]));
 assert.deepEqual(control.poll(phone,[event]),[]);
 assert.deepEqual(control.forSeat('other'),[]);
 assert.equal(control.request('other',key,'answer',request),false);
 assert.equal(control.request('owner',key,'hangup',request),false);
 assert.equal(control.request('owner',key,'answer',request),true);
 assert.equal(control.request('owner',key,'reject',randomUUID()),false);
 assert.deepEqual(control.poll(otherPhone,[event]),[]);
 assert.deepEqual(control.poll(phone,[event]),[{id:request,call:id,action:'answer'}]);
 assert.deepEqual(control.poll(phone,[{...event,applied:request}]),[]);
 assert.equal(control.forSeat('owner')[0].pending,true);
 control.poll(phone,[{...event,state:'active'}]);
 assert.equal(control.forSeat('owner')[0].pending,false);
 assert.equal(control.request('owner',key,'hangup',randomUUID()),true);
 route=false;
 assert.deepEqual(control.poll(phone,[{...event,state:'active'}]),[]);
 time+=4100;
 route=true;
 assert.deepEqual(control.poll(phone,[{...event,state:'active'}]),[]);
 control.poll(phone,[{...event,state:'ended'}]);
 assert.equal(events.at(-1).state,'ended');
 assert.equal(control.request('owner',key,'hangup',request),false);
 control.poll(phone,[event]);
 phoneEnabled=false;
 control.sweep();
 assert.equal(events.at(-1).state,'unavailable');
});
