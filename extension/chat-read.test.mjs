import test from 'node:test';
import assert from 'node:assert/strict';
import {reconcileUnread,markPeerRead} from './chat-read.mjs';

const messages=[{id:'a',from:'one',to:'self'},{id:'b',from:'two',to:'self'},{id:'c',from:'self',to:'one'}];
test('restores unread incoming messages and ignores outgoing messages',()=>{
 const state=reconcileUnread(null,messages,'self');
 assert.deepEqual(state.unread,[{id:'a',from:'one'},{id:'b',from:'two'}]);
 const persisted=JSON.parse(JSON.stringify(markPeerRead(state,'one',['a'])));
 assert.deepEqual(reconcileUnread(persisted,messages,'self').unread,[{id:'b',from:'two'}]);
});
test('new offline messages remain unread and reading another peer does not clear them',()=>{
 const state=markPeerRead(reconcileUnread(null,messages,'self'),'one',['a','b']);
 const restored=reconcileUnread(state,[...messages,{id:'d',from:'one',to:'self'}],'self');
 assert.deepEqual(restored.unread,[{id:'b',from:'two'},{id:'d',from:'one'}]);
 assert.deepEqual(markPeerRead(restored,'one',['a']).unread,restored.unread);
});
