import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {localChatStore} from './chat.mjs';
import {cleanRepeat,recurringSlot} from './task-repeat.mjs';

test('monthly anchors survive short months and preserve local time across DST',()=>{
 const rule=cleanRepeat({interval:'monthly',start:'2028-01-31T12:00',zone:'Europe/Berlin'});
 assert.equal(recurringSlot(rule,1).due,'2028-02-29');
 assert.equal(recurringSlot(rule,2).due,'2028-03-31');
 assert.equal(new Date(recurringSlot(rule,2).dueAt).toISOString(),'2028-03-31T10:00:00.000Z');
 const gap=cleanRepeat({interval:'weekly',start:'2028-03-19T02:30',zone:'Europe/Berlin'});
 assert.equal(new Date(recurringSlot(gap,1).dueAt).toISOString(),'2028-03-26T01:30:00.000Z');
 assert.equal(cleanRepeat({...rule,start:'2028-02-30T12:00'}),null);
});

test('generates separate recurring tasks, recovers from downtime, deduplicates and stops a series',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'callbridge-repeat-'));
 t.after(()=>rm(dir,{recursive:true,force:true}));
 const path=join(dir,'chat.json');
 const store=localChatStore(path), allowed=()=>true;
 const repeat={interval:'monthly',start:'2028-01-10T12:00',zone:'Europe/Moscow'};
 const draft={to:'manager',title:'Зарплата',remind:true,submissionId:randomUUID(),repeat};
 const first=await store.createTask(draft,'owner',allowed);
 assert.equal(first.due,'2028-01-10');
 assert.equal((await store.createTask(draft,'owner',allowed)).id,first.id);
 assert.deepEqual(await store.advanceTasks(Date.parse('2028-01-10T08:59Z'),allowed),[]);
 await store.changeTask({id:first.id,status:'done',revision:1},'manager',allowed);
 const [second]=await store.advanceTasks(Date.parse('2028-01-10T08:59Z'),allowed);
 assert.equal(second.due,'2028-02-10');
 assert.equal(second.remind,true);
 assert.notEqual(second.id,first.id);
 assert.deepEqual(await store.advanceTasks(Date.parse('2028-01-10T08:59Z'),allowed),[]);
 const reopened=localChatStore(path);
 const catchup=Date.parse('2028-05-22T12:00Z');
 assert.equal((await reopened.advanceTasks(catchup,allowed))[0].due,'2028-05-10');
 assert.equal((await reopened.advanceTasks(catchup,allowed))[0].due,'2028-06-10');
 assert.deepEqual(await reopened.advanceTasks(catchup,allowed),[]);
 await assert.rejects(reopened.stopRepeat(first.id,'manager',allowed));
 await reopened.stopRepeat(first.id,'owner',allowed);
 assert.deepEqual(await reopened.advanceTasks(Date.parse('2028-07-12T12:00Z'),allowed),[]);
 assert.ok(reopened.tasksFor('manager').every(task=>task.repeatActive===false));
});

test('templates and call outcomes are private and persist after reopen',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'callbridge-tools-'));
 t.after(()=>rm(dir,{recursive:true,force:true}));
 const path=join(dir,'chat.json'), store=localChatStore(path), allowed=()=>true;
 const props={kind:'task',text:'Перезвонить клиенту',description:'Уточнить доставку',delay:7,clock:'12:00',remind:true};
 const [template]=await store.changeTemplate(props,'owner',allowed);
 assert.equal((await store.changeTemplate(props,'owner',allowed)).length,1);
 const outcome={id:'phone:call1',phone:'+7900 000 00 01',text:'Доставка во вторник',revision:0};
 await store.saveOutcome(outcome,'owner',allowed);
 await assert.rejects(store.saveOutcome(outcome,'owner',allowed));
 const reopened=localChatStore(path);
 await reopened.load();
 assert.equal(reopened.templatesFor('owner')[0].id,template.id);
 assert.deepEqual(reopened.templatesFor('other'),[]);
 const sameNumber={id:'phone:call2',phone:'+79000000001'};
 assert.equal(reopened.outcomeFor('owner',sameNumber).previous.text,outcome.text);
 assert.equal(reopened.outcomeFor('other',sameNumber).previous,null);
});

test('callback saves outcome and reminder together, retries once and preserves conflicting outcomes',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'callbridge-callback-'));
 t.after(()=>rm(dir,{recursive:true,force:true}));
 const path=join(dir,'chat.json'), store=localChatStore(path), allowed=()=>true;
 const dueAt=Date.now()+3600000;
 const callback={id:'phone:call1',phone:'+79000000001',title:'Перезвонить клиенту',text:'Завтра уточнить доставку',
  revision:0,due:new Date(dueAt).toISOString().slice(0,10),dueAt,submissionId:randomUUID()};
 const first=await store.scheduleCallback(callback,'manager',allowed);
 assert.equal(first.outcome.current.text,callback.text);
 assert.equal(first.task.remind,true);
 assert.equal((await store.scheduleCallback(callback,'manager',allowed)).task.id,first.task.id);
 await assert.rejects(store.scheduleCallback({...callback,submissionId:randomUUID()},'manager',allowed));
 await assert.rejects(store.scheduleCallback({...callback,text:'Другой текст'},'manager',allowed));
 const reopened=localChatStore(path);
 await reopened.load();
 assert.equal(reopened.tasksFor('manager').length,1);
 assert.equal(reopened.outcomeFor('manager',callback).current.text,callback.text);
 assert.deepEqual(reopened.tasksFor('other'),[]);
});

test('checklist progress is executor-only and independent across recurring tasks',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'callbridge-checklist-'));
 t.after(()=>rm(dir,{recursive:true,force:true}));
 const path=join(dir,'chat.json'), store=localChatStore(path), allowed=()=>true;
 const repeat={interval:'monthly',start:'2028-01-10T12:00',zone:'Europe/Moscow'};
 const steps=['Сверить суммы','Отправить ведомость'];
 const [template]=await store.changeTemplate({kind:'task',text:'Зарплата',steps},'owner',allowed);
 const first=await store.createTask({to:'manager',title:template.text,steps:template.steps,repeat,submissionId:randomUUID()},'owner',allowed);
 const check={id:first.id,revision:1,step:0,checked:true};
 await assert.rejects(store.changeTask(check,'owner',allowed));
 const updated=await store.changeTask(check,'manager',allowed);
 assert.equal(updated.checklist[0].done,true);
 assert.equal((await store.changeTask(check,'manager',allowed)).revision,2);
 await store.changeTask({id:first.id,status:'done',revision:2},'manager',allowed);
 const [next]=await store.advanceTasks(Date.parse('2028-01-10T08:59Z'),allowed);
 assert.deepEqual(next.checklist,steps.map(text=>({text,done:false})));
 assert.equal(store.tasksFor('owner').find(task=>task.id===first.id).checklist[0].done,true);
});
