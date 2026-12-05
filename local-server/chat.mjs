import {cleanRepeat,recurringSlot,nextRecurring} from './task-repeat.mjs';
import {createHash,randomUUID} from 'node:crypto';
import {mkdir,readFile,rename,writeFile,rm} from 'node:fs/promises';
import {dirname} from 'node:path';

export const MAX_CHAT_LENGTH=2000;
export const MAX_CHAT_HISTORY=100;
export const CHAT_PAGE_SIZE=30;
const MAX_MESSAGES=5000;
const MAX_GROUPS=100;
const MAX_GROUP_MEMBERS=25;
const MAX_TASKS=500;
const phoneDigits=phone=>typeof phone==='string'?phone.replace(/\D/g,'').slice(0,24):'';
function cleanChecklist(steps=[]){
 if(!Array.isArray(steps)||steps.length>12)return null;
 const text=steps.map(step=>cleanChatText(step,120));
 return text.every(Boolean)?text.map(item=>({text:item,done:false})):null;
}
function outcomeChange({id,phone,text,revision}){
 const body=cleanChatText(text,1200);
 if(!body||typeof id!=='string'||!id||id.length>200||id.startsWith('test:')||!Number.isSafeInteger(revision))throw Error('Invalid outcome');
 return {text:body,apply(entry){
  const previous=entry.outcomes.find(item=>item.id===id);
  if((previous?.revision??0)!==revision)throw Error('Outcome changed');
  const outcome={id,number:phoneDigits(phone),text:body,revision:revision+1,updatedAt:Date.now()};
  return {...entry,outcomes:[outcome,...entry.outcomes.filter(item=>item.id!==id)].slice(0,150)};
 }};
}
const taskStatuses=new Set(['open','doing','done']);
export function cleanChatText(value,max=MAX_CHAT_LENGTH){
 if(typeof value!=='string')return null;
 const text=value.trim();
 return text&&text.length<=max&&!/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/u.test(text)?text:null;
}
export function validateChatMessage(input, sender, workstations) {
 if(!input || input.type!=='chat-send' || typeof input.to!=='string' || typeof input.text!=='string') return null;
 const to=workstations.find(w=>w.id===input.to && w.enabled!==false);
 if(!to || to.id===sender || !workstations.some(w=>w.id===sender && w.enabled!==false)) return null;
 const text=cleanChatText(input.text);
 if(!text)return null;
 const card=input.card===undefined?undefined:cleanClientCard(input.card);
 if(card===null)return null;
 return {id:randomUUID(),from:sender,to:to.id,text,time:Date.now(),...(card?{card}:{})};
}
function cleanClientCard(fields){
 if(!Array.isArray(fields)||!fields.length||fields.length>16)return null;
 const card=[];
 for(const field of fields){
  const label=cleanChatText(field?.label,80),value=cleanChatText(field?.value,500);
  if(!label||!value)return null;
  card.push({label,value});
 }
 return card.reduce((length,field)=>length+field.label.length+field.value.length,0)<=2000?card:null;
}
function validDueDate(value){
 if(value==='')return true;
 if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))return false;
 const date=new Date(value);
 return Number.isFinite(date.getTime())&&date.toISOString().slice(0,10)===value;
}
async function readJson(path){
 try{return JSON.parse(await readFile(path,'utf8'));}
 catch(error){if(error.code!=='ENOENT')throw error;}
}
async function saveJson(path,data){
 await mkdir(dirname(path),{recursive:true,mode:0o700});
 const temporary=path+'.'+randomUUID()+'.tmp';
 try{
  await writeFile(temporary,JSON.stringify(data),{flag:'wx',mode:0o600});
  await rename(temporary,path);
 }finally{await rm(temporary,{force:true}).catch(()=>{});}
}
export function localChatStore(path='chat-messages.json') {
 const sharedPath=path+'.workspace.json';
 let messages=[];
 let groupMessages=[];
 let groups=[];
 let tasks=[];
 let notes=[];
 let series=[];
 let tools=[];
 let groupRevision=0;
 let queue=Promise.resolve();
 let loading;
 const load=()=>loading??=(async()=>{
  const [direct,shared]=await Promise.all([readJson(path),readJson(sharedPath)]);
  const combined=direct!==undefined&&!Array.isArray(direct);
  const directList=combined?direct?.messages:direct??[];
  const workspace=shared??(combined?direct:{messages:[],groups:[],tasks:[]});
  if(!Array.isArray(directList)||!Array.isArray(workspace?.messages)||!Array.isArray(workspace.groups)||(workspace.tasks!==undefined&&!Array.isArray(workspace.tasks)))throw Error('Invalid local chat data');
  if(workspace.notes!==undefined&&!Array.isArray(workspace.notes))throw Error('Invalid local notes');
  for(const key of ['series','tools'])if(workspace[key]!==undefined&&!Array.isArray(workspace[key]))throw Error('Invalid local workspace');
  const valid=m=>m&&typeof m.id==='string'&&typeof m.from==='string'&&typeof m.to==='string'&&typeof m.text==='string'&&Number.isFinite(m.time);
  const next=directList.filter(m=>valid(m)&&!m.group).slice(-MAX_MESSAGES);
  const nextGroupMessages=workspace.messages.filter(m=>valid(m)&&m.group).slice(-MAX_MESSAGES);
  if(combined){
   if(shared===undefined)await saveJson(sharedPath,{messages:nextGroupMessages,groups:workspace.groups,tasks:workspace.tasks??[],notes:workspace.notes??[],series:workspace.series??[],tools:workspace.tools??[]});
   await saveJson(path,next);
  }
  messages=next;
  groupMessages=nextGroupMessages;
  groups=workspace.groups;
  tasks=workspace.tasks??[];
  notes=workspace.notes??[];
  series=workspace.series??[];
  tools=workspace.tools??[];
 })().catch(error=>{loading=undefined;throw error;});
 const update=change=>{
  const job=queue.then(async()=>{
   await load();
   const {next=messages,nextGroupMessages=groupMessages,nextGroups=groups,nextTasks=tasks,nextNotes=notes,nextSeries=series,nextTools=tools,result}=change();
   if(next!==messages){
    await saveJson(path,next);
    messages=next;
   }
   if(nextGroupMessages!==groupMessages||nextGroups!==groups||nextTasks!==tasks||nextNotes!==notes||nextSeries!==series||nextTools!==tools){
    await saveJson(sharedPath,{messages:nextGroupMessages,groups:nextGroups,tasks:nextTasks,notes:nextNotes,series:nextSeries,tools:nextTools});
    groupMessages=nextGroupMessages;
    if(groups!==nextGroups)groupRevision++;
    groups=nextGroups;
    tasks=nextTasks;
    notes=nextNotes;
    series=nextSeries;
    tools=nextTools;
   }
   return result;
  });
  queue=job.catch(()=>{});
  return job;
 };
 const privateTools=seat=>tools.find(entry=>entry.seat===seat)??{seat,templates:[],outcomes:[]};
 function updateTools(seat,allowed,change){
  return update(()=>{
   if(!allowed())throw Error('Workspace unavailable');
   const next=change(privateTools(seat));
   return {nextTools:[...tools.filter(entry=>entry.seat!==seat),next],result:next};
  });
 }
 function outcomeView(seat,{id,phone},outcomes=privateTools(seat).outcomes){
  const number=phoneDigits(phone);
  return {current:outcomes.find(item=>item.id===id)??null,
   previous:number?outcomes.find(item=>item.id!==id&&item.number===number)??null:null};
 }
 function prepareTask({to,title,description='',due='',dueAt=null,remind=false,repeat,submissionId,steps},actor,allowed){
   const checklist=cleanChecklist(steps);
   const name=cleanChatText(title,120);
   const details=description===''?'':cleanChatText(description,1200);
   const rule=repeat===undefined?null:cleanRepeat(repeat);
   if(repeat!==undefined&&!rule)throw Error('Invalid repeat');
   if(rule)({due,dueAt}=recurringSlot(rule,0));
   if(!checklist||!name||details===null||!validDueDate(due)||typeof remind!=='boolean'||
      (dueAt!==null&&(!Number.isSafeInteger(dueAt)||dueAt<1||dueAt>253402300799999))||
      (remind&&dueAt===null)||typeof submissionId!=='string'||!/^[a-f0-9-]{36}$/.test(submissionId))throw Error('Invalid task');
   return ()=>{
    if(!allowed(actor))throw Error('Invalid assignee');
    const duplicate=tasks.find(task=>task.id===submissionId);
    if(duplicate){
     if(JSON.stringify(duplicate.checklist?.map(step=>step.text)??[])!==JSON.stringify(checklist.map(step=>step.text))||JSON.stringify(duplicate.repeatRule??null)!==JSON.stringify(rule)||duplicate.from!==actor||duplicate.to!==to||duplicate.title!==name||duplicate.description!==details||duplicate.due!==due||(duplicate.dueAt??null)!==dueAt||Boolean(duplicate.remind)!==remind)throw Error('Task ID already used');
     return {result:rule?{...duplicate,repeatActive:series.some(item=>item.id===duplicate.seriesId)}:duplicate};
    }
    if(!allowed(to))throw Error('Invalid assignee');
    if(tasks.length>=MAX_TASKS||rule&&series.length>=100)throw Error('Task storage full');
    const time=Date.now();
    const task={id:submissionId,from:actor,to,title:name,description:details,due,...(dueAt===null?{}:{dueAt,remind}),...(checklist.length?{checklist}:{}),...(rule?{seriesId:submissionId,repeat:rule.interval,repeatRule:rule}:{}),status:'open',revision:1,createdAt:time,updatedAt:time};
    const nextSeries=rule?[...series,{id:task.id,from:actor,to,title:name,description:details,remind,rule,checklist,index:0,latest:task.id}]:series;
    return {nextTasks:[...tasks,task],nextSeries,result:rule?{...task,repeatActive:true}:task};
   };
 }
 function scheduleTasks(currentTasks,currentSeries,now,enabled){
  let nextTasks=currentTasks,nextSeries=currentSeries;
  const generated=[];
  for(const item of currentSeries){
   if(!enabled(item.from)||!enabled(item.to))continue;
   const latest=nextTasks.find(task=>task.id===item.latest);
   const next=nextRecurring(item,latest,now);
   if(!next)continue;
   if(nextTasks.length>=MAX_TASKS){
    const archived=nextTasks.filter(task=>task.seriesId&&task.status==='done'&&task.id!==task.seriesId&&
     !nextSeries.some(schedule=>schedule.latest===task.id)).sort((a,b)=>a.updatedAt-b.updatedAt)[0];
    if(!archived)continue;
    nextTasks=nextTasks.filter(task=>task!==archived);
   }
   const id=randomUUID();
   const task={id,from:item.from,to:item.to,title:item.title,description:item.description,
    due:next.due,dueAt:next.dueAt,remind:item.remind,seriesId:item.id,repeat:item.rule.interval,
    ...(item.checklist?.length?{checklist:item.checklist.map(step=>({...step,done:false}))}:{}),
    status:'open',revision:1,createdAt:now,updatedAt:now};
   nextTasks=[...nextTasks,task];
   nextSeries=nextSeries.map(entry=>entry===item?{...item,index:next.index,latest:id}:entry);
   generated.push(task);
  }
  return {nextTasks,nextSeries,result:generated};
 }
 const lookup=id=>groups.find(group=>group.id===id);
 const member=(group,seat)=>group?.members.find(entry=>entry.seat===seat);
 const groupCanRead=(message,seat)=>{
  const entry=member(lookup(message.to),seat);
  return Boolean(entry&&message.audience?.some(recipient=>recipient.seat===seat&&recipient.grant===entry.grant));
 };
 function view(message,seat){
  const {audience,groupReceipts,uploadDigest,uploadRequestId,submissionId,...visible}=message;
  if(!message.group)return visible;
  if(!groupCanRead(message,seat))return null;
  const entry=audience.find(recipient=>recipient.seat===seat);
  if(seat!==message.from)return {...visible,...groupReceipts?.[entry.grant]};
  const receipts=Object.values(groupReceipts??{});
  return {...visible,recipientCount:audience.length-1,deliveredCount:receipts.filter(r=>r.deliveredAt).length,readCount:receipts.filter(r=>r.readAt).length};
 }
 function accessible(workstation,peer,workstations){
  const enabled=new Set(workstations.filter(w=>w.enabled!==false).map(w=>w.id));
  if(!enabled.has(workstation)||peer!==undefined&&(!enabled.has(peer)||peer===workstation))return [];
  const direct=messages.filter(m=>(m.from===workstation||m.to===workstation)&&
   (peer===undefined||m.from===peer||m.to===peer)&&enabled.has(m.from===workstation?m.to:m.from));
  return peer===undefined?[...direct,...groupMessages.filter(m=>groupCanRead(m,workstation))]:direct;
 }
 function recent(visible,workstation,combined){
  const ordered=combined?visible.sort((a,b)=>a.time-b.time):visible;
  return ordered.slice(-MAX_CHAT_HISTORY).map(m=>view(m,workstation));
 }
 return {
  async load(){await load();},
  view,
  groupCanRead,
  groupRevision:()=>groupRevision,
  tasksFor(seat){return tasks.filter(task=>task.from===seat||task.to===seat).map(task=>
   task.seriesId?{...task,repeatActive:series.some(item=>item.id===task.seriesId)}:task);},
  templatesFor(seat){return privateTools(seat).templates;},
  async changeTemplate(data,seat,allowed){
   const checklist=cleanChecklist(data.steps);
   const types=new Set(['task','outcome']);
   const body=cleanChatText(data.text,data.kind==='task'?120:1200);
   const description=data.description===''||data.description===undefined?'':cleanChatText(data.description,1200);
   const delay=data.delay??null,clock=data.clock??'',remind=data.remind??false;
   const interval=data.interval??'',to=data.to??'';
   if(!data.remove&&(!checklist||!types.has(data.kind)||!body||description===null||
    (delay!==null&&(!Number.isInteger(delay)||delay<0||delay>365))||
    (clock!==''&&(typeof clock!=='string'||!/^([01]\d|2[0-3]):[0-5]\d$/.test(clock)))||
    (clock!==''&&delay===null)||typeof remind!=='boolean'||(remind&&!clock)||
    !['','daily','weekly','monthly'].includes(interval)||(interval&&!clock)||typeof to!=='string'||to.length>100))throw Error('Invalid template');
   const result=await updateTools(seat,allowed,entry=>{
    if(data.remove)return {...entry,templates:entry.templates.filter(item=>item.id!==data.id)};
    const properties={kind:data.kind,text:body,...(data.kind==='task'?{description,delay,clock,remind,interval,to,...(checklist.length?{steps:checklist.map(step=>step.text)}:{})}:{})};
    if(entry.templates.some(({id,...item})=>JSON.stringify(item)===JSON.stringify(properties)))return entry;
    if(entry.templates.filter(item=>item.kind===data.kind).length>=16)throw Error('Too many templates');
    return {...entry,templates:[...entry.templates,{id:randomUUID(),...properties}]};
   });
   return result.templates;
  },
  outcomeFor(seat,data){return outcomeView(seat,data);},
  async saveOutcome(data,seat,allowed){
   const change=outcomeChange(data);
   await updateTools(seat,allowed,change.apply);
   return outcomeView(seat,data);
  },
  advanceTasks(now,enabled){return update(()=>scheduleTasks(tasks,series,now,enabled));},
  stopRepeat(id,actor,allowed){
   return update(()=>{
    const current=series.find(item=>item.id===id);
    if(!allowed()||current?.from!==actor)throw Error('Series unavailable');
    return {nextSeries:series.filter(item=>item!==current),result:current};
   });
  },
  noteFor(seat){return notes.find(note=>note.seat===seat)??{text:'',revision:0};},
  saveNote({text,revision},seat,allowed){
   if(typeof text!=='string'||text.length>4000||/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/u.test(text)||!Number.isSafeInteger(revision)||revision<0)return Promise.reject(Error('Invalid note'));
   return update(()=>{
    if(!allowed())throw Error('Note unavailable');
    const previous=notes.find(note=>note.seat===seat);
    if((previous?.revision??0)!==revision)throw Error('Note changed');
    const note={seat,text,revision:revision+1};
    return {nextNotes:[...notes.filter(item=>item.seat!==seat),note],result:note};
   });
  },
  async createTask(data,actor,allowed){return update(prepareTask(data,actor,allowed));},
  async scheduleCallback(data,seat,allowed){
   const {id,revision,submissionId}=data;
   const prepareOutcome=outcomeChange(data);
   const outcomeHash=createHash('sha256').update(prepareOutcome.text).digest('hex');
   if(!Number.isSafeInteger(data.dueAt)||!data.due||typeof data.title!=='string')throw Error('Invalid callback');
   const description=typeof data.phone==='string'&&data.phone?'Телефон: '+data.phone.slice(0,80):'';
   const taskChange=prepareTask({
    to:seat,title:data.title,description,due:data.due,dueAt:data.dueAt,remind:true,submissionId
   },seat,()=>allowed());
   return update(()=>{
    const entry=privateTools(seat);
    const task=taskChange();
    if(task.nextTasks===undefined){
     if(task.result.callback!==id||task.result.callbackRevision!==revision||task.result.callbackHash!==outcomeHash){
      throw Error('Callback ID already used');
     }
     return {result:{task:task.result,outcome:outcomeView(seat,data)}};
    }
    if(data.dueAt<=Date.now())throw Error('Callback is not in the future');
    const changed=prepareOutcome.apply(entry);
    const scheduled={...task.result,callback:id,callbackRevision:revision,callbackHash:outcomeHash};
    return {
     nextTasks:[...tasks,scheduled],
     nextTools:[...tools.filter(item=>item.seat!==seat),changed],
     result:{task:scheduled,outcome:outcomeView(seat,data,changed.outcomes)}
    };
   });
  },
  changeTask({id,status,revision,step,checked},actor,allowed){
   const checklistUpdate=step!==undefined;
   if((checklistUpdate?(!Number.isInteger(step)||step<0||typeof checked!=='boolean'||status!==undefined):!taskStatuses.has(status))||!Number.isInteger(revision)||revision<1)return Promise.reject(Error('Invalid task status'));
   return update(()=>{
    const task=tasks.find(item=>item.id===id);
    if(!allowed()||task?.to!==actor)throw Error('Task cannot be updated');
    const visible=entry=>entry.seriesId?{...entry,repeatActive:series.some(item=>item.id===entry.seriesId)}:entry;
    if(checklistUpdate&&!task.checklist?.[step])throw Error('Checklist item unavailable');
    const alreadySet=checklistUpdate?task.checklist[step].done===checked:task.status===status;
    if(task.revision!==revision&&!(alreadySet&&task.revision===revision+1))throw Error('Task has changed');
    if(alreadySet)return {result:visible(task)};
    const changes=checklistUpdate?{checklist:task.checklist.map((item,index)=>index===step?{...item,done:checked}:item)}:{status};
    const updated={...task,...changes,revision:task.revision+1,updatedAt:Date.now()};
    return {nextTasks:tasks.map(item=>item===task?updated:item),result:visible(updated)};
   });
  },
  groupsFor(seat,workstations){
   const enabled=new Set(workstations.filter(w=>w.enabled!==false).map(w=>w.id));
   return groups.filter(group=>member(group,seat)).map(group=>({
    id:group.id,name:group.name,group:true,editable:group.owner===seat,
    members:group.members.map(entry=>entry.seat).filter(id=>enabled.has(id))
   }));
  },
  hasGroup(id,seat){return Boolean(member(lookup(id),seat));},
  groupGrant(id,seat){return member(lookup(id),seat)?.grant;},
  saveGroup({id,name,members,submissionId},actor,allowed){
   const title=cleanChatText(name,80);
   if(!title||!Array.isArray(members)||members.length>MAX_GROUP_MEMBERS||members.some(seat=>typeof seat!=='string')||
    submissionId!==undefined&&(id!==undefined||typeof submissionId!=='string'||!/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(submissionId)))return Promise.reject(Error('Invalid group'));
   const selected=[...new Set([actor,...members])];
   const creation=submissionId===undefined?undefined:{
    id:submissionId,
    hash:createHash('sha256').update(JSON.stringify([title,[...selected].sort()])).digest('hex')
   };
   return update(()=>{
    if(!allowed(actor)||selected.length<2||selected.length>MAX_GROUP_MEMBERS)throw Error('Invalid group');
    const prior=creation&&groups.find(item=>item.owner===actor&&item.creation?.id===creation.id);
    if(prior){
     if(prior.creation.hash!==creation.hash)throw Error('Group submission ID already used');
     return {result:{id:prior.id,affected:new Set([actor])}};
    }
    const existing=id===undefined?null:lookup(id);
    if((id!==undefined&&existing?.owner!==actor)||(!existing&&groups.length>=MAX_GROUPS)||!selected.every(allowed))throw Error('Invalid group');
    const group={...existing,id:existing?.id??'group:'+randomUUID(),owner:actor,name:title,
     members:selected.map(seat=>member(existing,seat)??{seat,grant:randomUUID()}),...(creation?{creation}:{})};
    return {nextGroups:existing?groups.map(item=>item===existing?group:item):[...groups,group],result:{id:group.id,affected:new Set([...selected,...(existing?.members??[]).map(entry=>entry.seat)])}};
   });
  },
  appendGroup(message,allowed,enabled){
   return update(()=>{
    const group=lookup(message.to);
    if(!allowed()||!member(group,message.from))throw Error('Group access denied');
    const record={...message,group:true,audience:group.members.filter(entry=>enabled(entry.seat))};
    return {nextGroupMessages:[...groupMessages,record].slice(-MAX_MESSAGES),result:record};
   });
  },
  sendMessage(message,{group,submissionId,allowed,enabled}){
   return update(()=>{
    const channel=group?lookup(message.to):null;
    if(!allowed()||(group&&!member(channel,message.from)))throw Error('Chat access denied');
    const matches=item=>item.from===message.from&&item.submissionId===submissionId;
    const prior=submissionId&&(messages.find(matches)??groupMessages.find(matches));
    if(prior){
     if(prior.to!==message.to||prior.text!==message.text||JSON.stringify(prior.card)!==JSON.stringify(message.card)||
      Boolean(prior.group)!==group||group&&!groupCanRead(prior,message.from))throw Error('Message ID already used');
     return {result:{message:prior,duplicate:true}};
    }
    const saved={
     ...message,
     ...(submissionId?{submissionId}:{}),
     ...(group?{group:true,audience:channel.members.filter(entry=>enabled(entry.seat))}:{})
    };
    const result={message:saved,duplicate:false};
    return group?{nextGroupMessages:[...groupMessages,saved].slice(-MAX_MESSAGES),result}:
     {next:[...messages,saved].slice(-MAX_MESSAGES),result};
   });
  },
  async groupAttachment(id,seat){
   await load();
   return groupMessages.find(message=>message.attachment?.id===id&&groupCanRead(message,seat))??null;
  },
  async attachmentIds(){
   await load();
   return new Set([...messages,...groupMessages].flatMap(message=>message.attachment?.id?[message.attachment.id]:[]));
  },
  async history(workstation, peer, workstations){
   await load();
   return recent(accessible(workstation,peer,workstations),workstation,peer===undefined);
  },
  async snapshot(workstation,workstations){
   await load();
   const visible=accessible(workstation,undefined,workstations);
   const unread=[];
   for(const message of visible){
    if(message.from===workstation)continue;
    const grant=message.group?member(lookup(message.to),workstation)?.grant:null;
    const readAt=grant?message.groupReceipts?.[grant]?.readAt:message.readAt;
    if(!readAt)unread.push({id:message.id,from:message.group?message.to:message.from});
   }
   return {messages:recent(visible,workstation,true),unread};
  },
  async page(workstation,peer,before){
   await load();
   const dialog=lookup(peer)?
    groupMessages.filter(m=>m.to===peer&&groupCanRead(m,workstation)):
    messages.filter(m=>(m.from===workstation&&m.to===peer)||(m.from===peer&&m.to===workstation));
   const end=before===undefined?dialog.length:dialog.findIndex(m=>m.id===before);
   if(end<0)return {messages:[],before:null};
   const start=Math.max(0,end-CHAT_PAGE_SIZE);
   return {messages:dialog.slice(start,end).map(m=>view(m,workstation)),before:start>0?dialog[start].id:null};
  },
  receipt(workstation,ids,read,allowed){
   const selected=new Set(ids);
   return update(()=>{
    const changed=[];
    const now=Date.now();
    const apply=message=>{
     if(!selected.has(message.id)||!allowed(message.from,message.group))return message;
     if(message.group?message.from===workstation||!groupCanRead(message,workstation):message.to!==workstation)return message;
     const grant=message.group?member(lookup(message.to),workstation).grant:null;
     const previous=grant?message.groupReceipts?.[grant]??{}:message;
     if(previous.deliveredAt&&(!read||previous.readAt))return message;
     const receipt={deliveredAt:previous.deliveredAt??now};
     if(read)receipt.readAt=previous.readAt??now;
     const updated=grant?{...message,groupReceipts:{...message.groupReceipts,[grant]:receipt}}:{...message,...receipt};
     changed.push(updated);
     return updated;
    };
    const next=messages.map(apply);
    const directChanged=changed.length>0;
    const nextGroupMessages=groupMessages.map(apply);
    return {
     next:directChanged?next:messages,
     nextGroupMessages:changed.some(message=>message.group)?nextGroupMessages:groupMessages,
     result:changed
    };
   });
  },
  async findUpload(from,requestId){
   await load();
   const matches=m=>m.from===from&&m.uploadRequestId===requestId;
   return messages.find(matches)??groupMessages.find(matches)??null;
  },
  append(message) {
   return update(()=>({next:[...messages,message].slice(-MAX_MESSAGES),result:message}));
  }
 };
}

