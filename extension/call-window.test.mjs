import test from 'node:test';
import assert from 'node:assert/strict';
import {rememberCallWindowPosition,showCallWindow,displayedCallFields,callFieldOptions} from './widget.mjs';

function browserFixture(callDisplay){
 const session={};
 const local={callDisplay};
 const windows=new Map();
 const created=[],updates=[];
 const browser={
  runtime:{getURL:path=>'chrome-extension://callbridge/'+path},
  storage:{local:{get:async()=>local,set:async change=>Object.assign(local,change)},session:{get:async()=>session,set:async change=>Object.assign(session,change)}},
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
 assert.equal(created[0].url,'chrome-extension://callbridge/popup.html#call-window-mini');
 assert.equal(created[0].width,360);
 assert.equal(created[0].height,245);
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

test('the expanded window uses the saved mode',async()=>{
 const {browser,created}=browserFixture({mode:'full'});
 await showCallWindow(browser);
 assert.equal(created[0].url,'chrome-extension://callbridge/popup.html#call-window');
 assert.equal(created[0].width,460);
 assert.equal(created[0].height,580);
});

test('compact and expanded modes independently choose local Excel fields and keep copy values verbatim',()=>{
 const catalog=[{id:'excel:order',label:'Номер заказа'},{id:'excel:note',label:'Примечание'}];
 const order={...catalog[0],value:'000129'};
 const note={...catalog[1],value:'Строка 1\nСтрока 2'};
 const call={phone:'+79000000000',name:'Контакт',clients:[{fields:[order,note]}]};
 assert.deepEqual(callFieldOptions(catalog).map(field=>field.label),
  ['Номер телефона','Имя в контактах телефона','Номер заказа','Примечание']);
 const preferences={mini:{phone:false,contact:false,[order.id]:true},full:{[order.id]:false}};
 assert.deepEqual(displayedCallFields(call,preferences,'mini'),{basic:[],clients:[[order]]});
 assert.deepEqual(displayedCallFields(call,preferences,'full').clients,[[note]]);
 assert.deepEqual(displayedCallFields(call,undefined,'mini').clients,[]);
});

test('expanded calls from an older gateway keep labeled legacy fields',()=>{
 const {clients}=displayedCallFields({clients:[{name:'Клиент',crmId:'00129',company:'',manager:'  '}]},null,'full');
 assert.deepEqual(clients[0].map(({label,value})=>[label,value]),[['Имя','Клиент'],['ID в CRM','00129']]);
});

test('closing a moved call window restores its last normal position on the next call',async()=>{
 const {browser,session,windows,created}=browserFixture();
 await showCallWindow(browser);
 await rememberCallWindowPosition(browser,{id:1,state:'normal',left:-400,top:680});
 await rememberCallWindowPosition(browser,{id:1,state:'minimized',left:0,top:0});
 await rememberCallWindowPosition(browser,{id:7,state:'normal',left:22,top:33});
 windows.delete(1);
 delete session.callWindowId;
 await showCallWindow(browser);
 assert.equal(created[1].left,-400);
 assert.equal(created[1].top,680);
});
