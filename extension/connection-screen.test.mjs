import test from 'node:test';import assert from 'node:assert/strict';import {connectionScreen} from './widget.mjs';
test('unpaired opens welcome; explicit action opens setup',()=>{assert.equal(connectionScreen({}),'welcome');assert.equal(connectionScreen({editing:true}),'setup');});
test('existing pairing survives offline and popup reopen',()=>{assert.equal(connectionScreen({address:'wss://192.168.1.10:8765/ws',token:'a'.repeat(64),editing:true,connected:false}),'workspace');});
test('incomplete or malformed credential does not open workspace',()=>{assert.equal(connectionScreen({address:'wss://localhost',token:'bad'}),'welcome');assert.equal(connectionScreen({token:'a'.repeat(64)}),'welcome');});
