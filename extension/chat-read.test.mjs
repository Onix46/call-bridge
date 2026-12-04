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
test('keeps unread messages outside the recent window and applies gateway read state',()=>{
 const previous=reconcileUnread(null,messages,'self');
 const peers=[{id:'one'},{id:'two'}];
 assert.deepEqual(reconcileUnread(previous,[],'self',peers).unread,previous.unread);
 const snapshot=[{...messages[0],readAt:1}];
 assert.deepEqual(reconcileUnread(previous,snapshot,'self',peers).unread,[{id:'b',from:'two'}]);
 assert.deepEqual(reconcileUnread(previous,snapshot,'self',[{id:'one'}]).unread,[]);
});

test('recovers unread metadata even when the preview does not include that dialog',()=>{
 const previous={read:['already-read'],unread:[{id:'expired',from:'one'}]};
 const peers=[{id:'one'},{id:'group:team'}];
 const snapshot=[
  {id:'older',from:'one'},
  {id:'group-message',from:'group:team'},
  {id:'already-read',from:'one'},
  {id:'removed',from:'revoked'}
 ];
 const restored=reconcileUnread(previous,[],'self',peers,snapshot);
 assert.deepEqual(restored.unread,snapshot.slice(0,2));
 assert.deepEqual(restored.read,['already-read']);
 assert.deepEqual(reconcileUnread(restored,[],'self',peers,[]).unread,[]);
});
