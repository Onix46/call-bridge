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
 return {
  save({from,to,name,bytes,group=false}){
   const job=queue.then(async()=>{
    if(!safeFileName(name)||!Buffer.isBuffer(bytes)||!bytes.length||bytes.length>MAX_FILE_BYTES)throw Error('Invalid attachment');
    await mkdir(root,{recursive:true,mode:0o700});
    let total=0;
    for(const entry of await readdir(root)){if(uuid.test(entry))total+=(await stat(join(root,entry))).size;}
    if(total+bytes.length>MAX_TOTAL_BYTES)throw Error('Attachment storage full');
    const id=randomUUID(),path=join(root,id),tmp=path+'.tmp';
    const meta={id,from,to,name:safeFileName(name),size:bytes.length,time:Date.now(),...(group?{group:true}:{})};
    try{
     await writeFile(tmp,bytes,{flag:'wx',mode:0o600});
     await rename(tmp,path);
     await writeFile(path+'.json',JSON.stringify(meta),{flag:'wx',mode:0o600});
     return meta;
    }catch(error){await rm(path,{force:true}).catch(()=>{});await rm(path+'.json',{force:true}).catch(()=>{});throw error;}
    finally{await rm(tmp,{force:true}).catch(()=>{});}
   });
   queue=job.catch(()=>{});return job;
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
  },
  async remove(id){if(!uuid.test(id))return;await rm(join(root,id),{force:true});await rm(join(root,id+'.json'),{force:true});}
 };
}

