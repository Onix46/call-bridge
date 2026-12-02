import test from 'node:test';
import assert from 'node:assert/strict';
import {showCallWindow,clientDisplayFields} from './widget.mjs';

function browserFixture(){
 const session={};
 const windows=new Map();
 const created=[],updates=[];
 const browser={
  runtime:{getURL:path=>'chrome-extension://callbridge/'+path},
  storage:{session:{get:async()=>session,set:async change=>Object.assign(session,change)}},
  windows:{
   async get(id){if(!windows.has(id))throw Error('Window closed');return windows.get(id);},
   async create(options){created.push(options);const id=created.length;windows.set(id,{state:'normal'});return {id};},
   async update(id,options){updates.push({id,...options});Object.assign(windows.get(id),options);}
  }
 };
 return {browser,session,windows,created,updates};
}

test('reuses the call window and creates a fresh one only after it is closed',async()=>{
 const {browser,session,windows,created,updates}=browserFixture();
 await showCallWindow(browser);
 assert.equal(created[0].url,'chrome-extension://callbridge/popup.html#call-window');
 assert.equal(created[0].type,'popup');
 assert.equal(created[0].focused,true);
 await showCallWindow(browser);
 assert.equal(created.length,1);
 assert.deepEqual(updates,[]);
 await showCallWindow(browser,{focusExisting:true});
 assert.deepEqual(updates,[{id:1,focused:true}]);
 windows.delete(session.callWindowId);
 await showCallWindow(browser);
 assert.equal(created.length,2);
 assert.equal(session.callWindowId,2);
});

test('a later call can restore a minimized call window',async()=>{
 const {browser,windows,updates}=browserFixture();
 await showCallWindow(browser);
 windows.get(1).state='minimized';
 await showCallWindow(browser);
 assert.deepEqual(updates,[{id:1,state:'normal'},{id:1,focused:true}]);
});

test('each populated client field can be copied without modifying its value',()=>{
 assert.deepEqual(clientDisplayFields({
  name:'Клиент',crmId:'00129',company:'',manager:'  ',note:'Строка 1\nСтрока 2'
 }),[['Имя','Клиент'],['ID в CRM','00129'],['Комментарий','Строка 1\nСтрока 2']]);
 assert.deepEqual(clientDisplayFields({name:'Старая база'}),[['Имя','Старая база']]);
});
