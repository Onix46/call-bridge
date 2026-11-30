import test from 'node:test';import assert from 'node:assert/strict';import {validatedLanAddress} from './check-network.mjs';
test('unassigned or public IP rejected before reading keys',()=>{for(const ip of ['8.8.8.8','192.168.1.9','127.0.0.1','bad'])assert.throws(()=>validatedLanAddress('.',ip,{}),/Private LAN address/);});
test('assigned private IP without matching certificate fails closed',()=>assert.throws(()=>validatedLanAddress('/missing','192.168.1.9',{eth:[{internal:false,address:'192.168.1.9'}]}),/Valid TLS certificate/));
