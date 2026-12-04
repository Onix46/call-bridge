import {randomUUID} from 'node:crypto';
import {mkdir,writeFile,readFile,rm,rename,stat,readdir} from 'node:fs/promises';
import {join} from 'node:path';
export const MAX_FILE_BYTES=20*1024*1024;
export const MAX_TOTAL_BYTES=512*1024*1024;
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
export function safeFileName(name){
 if(typeof name!=='string'||name.length>180||/[\\/\x00-\x1f\x7f]/u.test(name))return null;
 const filename=name.trim();
 return filename&&filename!=='.'&&filename!=='..'?filename:null;
}
export function localFileStore(root){
 let queue=Promise.resolve();
 const enqueue=run=>{
  const job=queue.then(run);
  queue=job.catch(()=>{});
  return job;
 };
 async function commit(id){
  if(!uuid.test(id))throw Error('Invalid attachment ID');
  const path=join(root,id);
  const data=await stat(path);
  if(!data.isFile()||data.size<1||data.size>MAX_FILE_BYTES)throw Error('Invalid attachment data');
  try{
   await rename(path+'.pending',path+'.json');
   return true;
  }catch(error){
   if(error.code!=='ENOENT')throw error;
   await stat(path+'.json');
   return false;
  }
 }
 async function remove(id){
  if(!uuid.test(id))return;
  const path=join(root,id);
  for(const suffix of ['', '.tmp', '.json', '.pending'])await rm(path+suffix,{force:true});
 }
 return {
  save({from,to,name,bytes,group=false,pending=false}){
   return enqueue(async()=>{
    if(!safeFileName(name)||!Buffer.isBuffer(bytes)||!bytes.length||bytes.length>MAX_FILE_BYTES)throw Error('Invalid attachment');
    await mkdir(root,{recursive:true,mode:0o700});
    let total=0;
    for(const entry of await readdir(root)){if(uuid.test(entry))total+=(await stat(join(root,entry))).size;}
    if(total+bytes.length>MAX_TOTAL_BYTES)throw Error('Attachment storage full');
    const id=randomUUID(),path=join(root,id),tmp=path+'.tmp';
    const meta={id,from,to,name:safeFileName(name),size:bytes.length,time:Date.now(),...(group?{group:true}:{})};
    try{
     await writeFile(path+'.pending',JSON.stringify(meta),{flag:'wx',mode:0o600});
     await writeFile(tmp,bytes,{flag:'wx',mode:0o600});
     await rename(tmp,path);
     if(!pending)await commit(id);
     return meta;
    }catch(error){await remove(id).catch(()=>{});throw error;}
    finally{await rm(tmp,{force:true}).catch(()=>{});}
   });
  },
  commit,
  remove,
  recover(getReferences){
   return enqueue(async()=>{
    let entries;
    try{entries=await readdir(root);}catch(error){if(error.code==='ENOENT')return;throw error;}
    const pending=entries.filter(name=>name.endsWith('.pending')).map(name=>name.slice(0,-8)).filter(id=>uuid.test(id));
    if(!pending.length)return;
    const references=await getReferences();
    const stored=new Set(entries);
    let failure;
    for(const id of pending){
     try{
      if(stored.has(id+'.json'))await rm(join(root,id+'.pending'),{force:true});
      else if(references.has(id))await commit(id);
      else await remove(id);
     }catch(error){failure??=error;}
    }
    if(failure)throw failure;
   });
  },
  async get(id,seat,canReadGroup=()=>false){
   if(typeof id!=='string'||!uuid.test(id))return null;
   try{
    const path=join(root,id),meta=JSON.parse(await readFile(path+'.json','utf8'));
    if(meta.id!==id||!safeFileName(meta.name)||(meta.group?!await canReadGroup(meta):(meta.from!==seat&&meta.to!==seat)))return null;
    const bytes=await readFile(path);
    if(bytes.length!==meta.size||bytes.length>MAX_FILE_BYTES)return null;
    return {meta,bytes};
   }catch(error){if(error.code==='ENOENT')return null;throw error;}
  }
 };
}

