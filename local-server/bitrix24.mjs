import {randomUUID} from 'node:crypto';
import {mkdirSync, readFileSync, renameSync, rmSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {normalize} from './routing.mjs';

export const bitrix24Fields = [
 {id:'bitrix24:name',label:'Контакт в Битрикс24'},
 {id:'bitrix24:id',label:'ID в Битрикс24'},
];

function webhookUrl(value) {
 try {
  if(typeof value !== 'string' || value.length > 512) throw Error();
  const url = new URL(value.trim());
  if(url.protocol !== 'https:' || url.username || url.password || url.port || url.search || url.hash ||
     !/^[a-z0-9][a-z0-9-]*\.bitrix24\.(?:ru|com)$/.test(url.hostname) ||
     !/^\/rest\/[1-9]\d*\/[a-zA-Z0-9_-]+\/?$/.test(url.pathname)) throw Error();
  if(!url.pathname.endsWith('/')) url.pathname += '/';
  return url;
 } catch {
  throw Error('Укажите HTTPS-адрес входящего вебхука облачного Битрикс24 в формате /rest/ID/ключ/.');
 }
}

async function request(url, method, params, signal) {
 try {
  const response = await fetch(new URL(method, url), {
   method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(params), redirect:'error', signal,
  });
  if(!response.ok || !response.body) {
   await response.body?.cancel();
   throw Error();
  }
  const chunks = [];
  let size = 0;
  for await(const chunk of response.body) {
   size += chunk.length;
   if(size > 65536) throw Error();
   chunks.push(chunk);
  }
  const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  if(!body || body.error || !Object.hasOwn(body,'result')) throw Error();
  return body.result;
 } catch {
  throw Error('Битрикс24 не ответил или отклонил запрос. Проверьте адрес и право чтения CRM.');
 }
}

function contactList(url, ids, signal) {
 return request(url, 'crm.item.list', {
  entityTypeId:3, filter:{id:ids}, select:['id','name','lastName'],
 }, signal);
}

export function bitrix24Connection(directory) {
 let pending = 0;

 function configFile() {
  const folder = directory();
  return folder ? join(folder,'bitrix24.json') : null;
 }

 function savedWebhook() {
  const file = configFile();
  try {
   return file ? webhookUrl(JSON.parse(readFileSync(file,'utf8')).webhook) : null;
  } catch {
   return null;
  }
 }

 return {
  status() {
   return {available:Boolean(configFile()),enabled:Boolean(savedWebhook())};
  },
  async save(value) {
   const folder = directory();
   const file = configFile();
   if(!folder || !file) throw Error('Сначала активируйте Call Bridge Server.');
   const url = webhookUrl(value);
   const result = await contactList(url,[0],AbortSignal.timeout(4000));
   if(!Array.isArray(result?.items)) throw Error('Битрикс24 вернул неожиданный ответ.');
   if(configFile() !== file) throw Error('Аккаунт установки изменился. Повторите настройку.');
   mkdirSync(folder,{recursive:true,mode:0o700});
   const temporary = file + '.' + randomUUID() + '.tmp';
   try {
    writeFileSync(temporary,JSON.stringify({webhook:url.href}),{mode:0o600,flag:'wx'});
    renameSync(temporary,file);
   } finally {
    rmSync(temporary,{force:true});
   }
   return this.status();
  },
  disable() {
   const file = configFile();
   if(file) rmSync(file,{force:true});
   return this.status();
  },
  async lookup(number) {
   const phone = normalize(number);
   const url = savedWebhook();
   if(!url || !/^\d{7,15}$/.test(phone) || pending >= 4) return [];
   pending++;
   try {
    const signal = AbortSignal.timeout(1500);
    const matches = await request(url,'crm.duplicate.findbycomm',{
     entity_type:'CONTACT',type:'PHONE',values:['+' + phone],
    },signal);
    const ids = [...new Set((Array.isArray(matches?.CONTACT) ? matches.CONTACT : [])
     .map(String).filter(id=>/^[1-9]\d{0,14}$/.test(id)))].slice(0,5);
    if(!ids.length) return [];
    const result = await contactList(url,ids,signal);
    if(!Array.isArray(result?.items) || savedWebhook()?.href !== url.href) return [];
    return result.items.filter(item=>item && ids.includes(String(item.id))).slice(0,5).map(item=>({
     fields:bitrix24Fields.map((field,index)=>({...field,value:index ?
      String(item.id) : [item.name,item.lastName].filter(value=>typeof value==='string').join(' ').trim().slice(0,160)})),
     crmUrl:new URL('/crm/contact/details/' + item.id + '/',url.origin).href,
    }));
   } catch {
    return [];
   } finally {
    pending--;
   }
  },
 };
}
