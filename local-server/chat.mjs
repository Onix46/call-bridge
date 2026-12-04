import {randomUUID} from 'node:crypto';
import {mkdir,readFile,rename,writeFile,rm} from 'node:fs/promises';
import {dirname} from 'node:path';

export const MAX_CHAT_LENGTH=2000;
export const MAX_CHAT_HISTORY=100;
export const CHAT_PAGE_SIZE=30;
const MAX_MESSAGES=5000;
export function validateChatMessage(input, sender, workstations) {
 if(!input || input.type!=='chat-send' || typeof input.to!=='string' || typeof input.text!=='string') return null;
 const to=workstations.find(w=>w.id===input.to && w.enabled!==false);
 if(!to || to.id===sender || !workstations.some(w=>w.id===sender && w.enabled!==false)) return null;
 const text=input.text.trim();
 if(!text || text.length>MAX_CHAT_LENGTH || /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/u.test(text))return null;
 return {id:randomUUID(),from:sender,to:to.id,text,time:Date.now()};
}
export function localChatStore(path='chat-messages.json') {
 let messages=[];
 let queue=Promise.resolve();
 let loading;
 const load=()=>loading??=(async()=>{
  try{
   const data=JSON.parse(await readFile(path,'utf8'));
   if(!Array.isArray(data))throw Error('Invalid local chat data');
   messages=data.filter(m=>m&&typeof m.id==='string'&&typeof m.from==='string'&&typeof m.to==='string'&&typeof m.text==='string'&&Number.isFinite(m.time)).slice(-MAX_MESSAGES);
  }catch(e){if(e.code!=='ENOENT')throw e;}
 })().catch(error=>{loading=undefined;throw error;});
 const update=change=>{
  const job=queue.then(async()=>{
   await load();
   const {next,result}=change(messages);
   if(next===messages)return result;
   await mkdir(dirname(path),{recursive:true,mode:0o700});
   const temporary=path+'.'+randomUUID()+'.tmp';
   try{
    await writeFile(temporary,JSON.stringify(next),{flag:'wx',mode:0o600});
    await rename(temporary,path);
    messages=next;
   }finally{await rm(temporary,{force:true}).catch(()=>{});}
   return result;
  });
  queue=job.catch(()=>{});
  return job;
 };
 return {
  async load(){await load();},
  async history(workstation, peer, workstations){
   await load();
   if(!workstations.some(w=>w.id===workstation&&w.enabled!==false))return [];
   if(peer!==undefined&&(!workstations.some(w=>w.id===peer&&w.enabled!==false)||peer===workstation))return [];
   return messages.filter(m=>(m.from===workstation||m.to===workstation)&&
    (peer===undefined||m.from===peer||m.to===peer)&&
    workstations.some(w=>w.id===(m.from===workstation?m.to:m.from)&&w.enabled!==false)).slice(-MAX_CHAT_HISTORY);
  },
  async page(workstation,peer,before){
   await load();
   const dialog=messages.filter(m=>(m.from===workstation&&m.to===peer)||(m.from===peer&&m.to===workstation));
   const end=before===undefined?dialog.length:dialog.findIndex(m=>m.id===before);
   if(end<0)return {messages:[],before:null};
   const start=Math.max(0,end-CHAT_PAGE_SIZE);
   return {messages:dialog.slice(start,end),before:start>0?dialog[start].id:null};
  },
  receipt(workstation,ids,read,allowed){
   const selected=new Set(ids);
   return update(current=>{
    const changed=[];
    const now=Date.now();
    const next=current.map(message=>{
     if(message.to!==workstation||!selected.has(message.id)||!allowed(message.from))return message;
     if(message.deliveredAt&&(!read||message.readAt))return message;
     const updated={...message,deliveredAt:message.deliveredAt??now};
     if(read)updated.readAt=message.readAt??now;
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
