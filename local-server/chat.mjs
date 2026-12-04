import {randomUUID} from 'node:crypto';
import {mkdir,readFile,rename,writeFile,rm} from 'node:fs/promises';
import {dirname} from 'node:path';

export const MAX_CHAT_LENGTH=2000;
export const MAX_CHAT_HISTORY=100;
export const CHAT_PAGE_SIZE=30;
const MAX_MESSAGES=5000;
const MAX_GROUPS=100;
const MAX_GROUP_MEMBERS=25;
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
 return {id:randomUUID(),from:sender,to:to.id,text,time:Date.now()};
}
export function localChatStore(path='chat-messages.json') {
 let messages=[];
 let groups=[];
 let groupRevision=0;
 let queue=Promise.resolve();
 let loading;
 const load=()=>loading??=(async()=>{
  try{
   const data=JSON.parse(await readFile(path,'utf8'));
   const list=Array.isArray(data)?data:data?.messages;
   if(!Array.isArray(list)||(!Array.isArray(data)&&!Array.isArray(data.groups)))throw Error('Invalid local chat data');
   messages=list.filter(m=>m&&typeof m.id==='string'&&typeof m.from==='string'&&typeof m.to==='string'&&typeof m.text==='string'&&Number.isFinite(m.time)).slice(-MAX_MESSAGES);
   groups=Array.isArray(data)?[]:data.groups;
  }catch(e){if(e.code!=='ENOENT')throw e;}
 })().catch(error=>{loading=undefined;throw error;});
 const update=change=>{
  const job=queue.then(async()=>{
   await load();
   const {next=messages,nextGroups=groups,result}=change(messages);
   if(next===messages&&nextGroups===groups)return result;
   await mkdir(dirname(path),{recursive:true,mode:0o700});
   const temporary=path+'.'+randomUUID()+'.tmp';
   try{
    const data=nextGroups.length?{messages:next,groups:nextGroups}:next;
    await writeFile(temporary,JSON.stringify(data),{flag:'wx',mode:0o600});
    await rename(temporary,path);
    messages=next;
    if(groups!==nextGroups)groupRevision++;
    groups=nextGroups;
   }finally{await rm(temporary,{force:true}).catch(()=>{});}
   return result;
  });
  queue=job.catch(()=>{});
  return job;
 };
 const lookup=id=>groups.find(group=>group.id===id);
 const member=(group,seat)=>group?.members.find(entry=>entry.seat===seat);
 const groupCanRead=(message,seat)=>{
  const entry=member(lookup(message.to),seat);
  return Boolean(entry&&message.audience?.some(recipient=>recipient.seat===seat&&recipient.grant===entry.grant));
 };
 function view(message,seat){
  const {audience,groupReceipts,uploadDigest,uploadRequestId,...visible}=message;
  if(!message.group)return visible;
  if(!groupCanRead(message,seat))return null;
  const entry=audience.find(recipient=>recipient.seat===seat);
  if(seat!==message.from)return {...visible,...groupReceipts?.[entry.grant]};
  const receipts=Object.values(groupReceipts??{});
  return {...visible,recipientCount:audience.length-1,deliveredCount:receipts.filter(r=>r.deliveredAt).length,readCount:receipts.filter(r=>r.readAt).length};
 }
 return {
  async load(){await load();},
  view,
  groupCanRead,
  groupRevision:()=>groupRevision,
  groupsFor(seat,workstations){
   const enabled=new Set(workstations.filter(w=>w.enabled!==false).map(w=>w.id));
   return groups.filter(group=>member(group,seat)).map(group=>({
    id:group.id,name:group.name,group:true,editable:group.owner===seat,
    members:group.members.map(entry=>entry.seat).filter(id=>enabled.has(id))
   }));
  },
  hasGroup(id,seat){return Boolean(member(lookup(id),seat));},
  groupGrant(id,seat){return member(lookup(id),seat)?.grant;},
  saveGroup({id,name,members},actor,allowed){
   const title=cleanChatText(name,80);
   if(!title||!Array.isArray(members)||members.length>MAX_GROUP_MEMBERS)return Promise.reject(Error('Invalid group'));
   const selected=[...new Set([actor,...members])];
   return update(()=>{
    const existing=id===undefined?null:lookup(id);
    if((id!==undefined&&existing?.owner!==actor)||(!existing&&groups.length>=MAX_GROUPS)||selected.length<2||selected.length>MAX_GROUP_MEMBERS||!selected.every(allowed))throw Error('Invalid group');
    const group={id:existing?.id??'group:'+randomUUID(),owner:actor,name:title,members:selected.map(seat=>member(existing,seat)??{seat,grant:randomUUID()})};
    return {nextGroups:existing?groups.map(item=>item===existing?group:item):[...groups,group],result:{id:group.id,affected:new Set([...selected,...(existing?.members??[]).map(entry=>entry.seat)])}};
   });
  },
  appendGroup(message,allowed,enabled){
   return update(current=>{
    const group=lookup(message.to);
    if(!allowed()||!member(group,message.from))throw Error('Group access denied');
    const record={...message,group:true,audience:group.members.filter(entry=>enabled(entry.seat))};
    return {next:[...current,record].slice(-MAX_MESSAGES),result:record};
   });
  },
  async groupAttachment(id,seat){
   await load();
   return messages.find(message=>message.group&&message.attachment?.id===id&&groupCanRead(message,seat))??null;
  },
  async history(workstation, peer, workstations){
   await load();
   if(!workstations.some(w=>w.id===workstation&&w.enabled!==false))return [];
   if(peer!==undefined&&(!workstations.some(w=>w.id===peer&&w.enabled!==false)||peer===workstation))return [];
   return messages.filter(m=>m.group?peer===undefined&&groupCanRead(m,workstation):(m.from===workstation||m.to===workstation)&&
    (peer===undefined||m.from===peer||m.to===peer)&&
    workstations.some(w=>w.id===(m.from===workstation?m.to:m.from)&&w.enabled!==false)).slice(-MAX_CHAT_HISTORY).map(m=>view(m,workstation));
  },
  async page(workstation,peer,before){
   await load();
   const dialog=messages.filter(m=>m.group?m.to===peer&&groupCanRead(m,workstation):(m.from===workstation&&m.to===peer)||(m.from===peer&&m.to===workstation));
   const end=before===undefined?dialog.length:dialog.findIndex(m=>m.id===before);
   if(end<0)return {messages:[],before:null};
   const start=Math.max(0,end-CHAT_PAGE_SIZE);
   return {messages:dialog.slice(start,end).map(m=>view(m,workstation)),before:start>0?dialog[start].id:null};
  },
  receipt(workstation,ids,read,allowed){
   const selected=new Set(ids);
   return update(current=>{
    const changed=[];
    const now=Date.now();
    const next=current.map(message=>{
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
    });
    return {next:changed.length?next:current,result:changed};
   });
  },
  async findUpload(from,requestId){
   await load();
   return messages.find(m=>m.from===from&&m.uploadRequestId===requestId)??null;
  },
  append(message) {
   return update(current=>({next:[...current,message].slice(-MAX_MESSAGES),result:message}));
  }
 };
}

