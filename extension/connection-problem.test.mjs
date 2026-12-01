import test from 'node:test';
import assert from 'node:assert/strict';
import {connectionProblem} from './widget.mjs';

test('distinguish licensing, transport, expired connection and credentials', () => {
 assert.equal(connectionProblem({opened:true,code:1008,reason:'License unavailable'}),'license');
 assert.equal(connectionProblem({opened:true,code:1008}),'credentials');
 assert.equal(connectionProblem({opened:false,code:1006}),'transport');
 assert.equal(connectionProblem({opened:true,code:1006}),'timeout');
 assert.equal(connectionProblem({opened:true,ready:true,code:1006}),'disconnected');
});
