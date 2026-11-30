import test from 'node:test';import assert from 'node:assert/strict';import {changeConfig} from './admin-config.mjs';import {recipients,authenticate} from './routing.mjs';
const base={phones:[{id:'p',name:'Phone',token:'a'.repeat(32)}],workstations:[{id:'w',name:'Seat',token:'b'.repeat(32)}],routes:[{phone:'p',workstation:'w'}]};
test('add phone without modifying original',()=>{const c=changeConfig(base,{op:'add',kind:'phones',name:'Second'});assert.equal(c.phones.length,2);assert.equal(base.phones.length,1);assert.equal(c.phones[1].token.length,64);});
test('delete removes routes',()=>assert.deepEqual(changeConfig(base,{op:'delete',kind:'phones',id:'p'}).routes,[]));
test('rotate revokes old credential',()=>assert.equal(authenticate(changeConfig(base,{op:'rotate',kind:'workstations',id:'w'}).workstations,base.workstations[0].token),undefined));
test('disable removes recipient',()=>assert.deepEqual(recipients(changeConfig(base,{op:'toggle',kind:'workstations',id:'w'}),'p'),[]));
test('invalid route rejected',()=>assert.throws(()=>changeConfig(base,{op:'routes',routes:[{phone:'p',workstation:'absent'}]})));
