import {createPublicKey,randomBytes} from 'node:crypto';
import {readFileSync,writeFileSync,renameSync,unlinkSync,existsSync} from 'node:fs';
export function loadAuthority(path='license-authority.json',bundled=new URL('./bundled-authority.json',import.meta.url)){
 const a=JSON.parse(readFileSync(existsSync(bundled)?bundled:path,'utf8'));const endpoint=new URL(a.endpoint);
 if(endpoint.protocol!=='https:'||endpoint.username||endpoint.password||endpoint.search||endpoint.hash||endpoint.pathname!=='/v1/lease')throw Error('Некорректный адрес сервиса лицензий');
 const key=createPublicKey(a.publicKey);if(key.asymmetricKeyType!=='ed25519')throw Error('Некорректный публичный ключ');
 return {endpoint:endpoint.href,publicKey:key.export({type:'spki',format:'pem'})};
}
export async function activate(authority,code,{request=fetch}={}){
 if(typeof code!=='string'||!/^[a-f0-9]{64}$/.test(code))throw Error('Проверьте код активации');
 const endpoint=new URL('/v1/activate',authority.endpoint);
 if(endpoint.protocol!=='https:')throw Error('Требуется HTTPS');
 const r=await request(endpoint.href,{method:'POST',redirect:'error',signal:AbortSignal.timeout(10000),headers:{'Content-Type':'application/json'},body:JSON.stringify({code})});
 if(!r.ok)throw Error('Активация не выполнена. Проверьте код и подписку.');
 const a=await r.json();
 if(typeof a.installation!=='string'||!/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(a.installation)||typeof a.token!=='string'||!/^[a-f0-9]{64}$/.test(a.token))throw Error('Некорректный ответ сервиса');
 return {...authority,installation:a.installation,token:a.token};
}
export function saveActivation(settings,path='license-config.json'){
 const temp=path+'.'+randomBytes(8).toString('hex')+'.tmp';
 try{writeFileSync(temp,JSON.stringify(settings,null,2),{mode:0o600,flag:'wx'});renameSync(temp,path);}
 finally{try{unlinkSync(temp);}catch{}}
}

export function clearActivation(path='license-config.json'){
 try{unlinkSync(path);}
 catch(error){
  if(error.code!=='ENOENT')throw Error('Не удалось удалить локальные данные входа. Вход в шлюзе сохранён.');
 }
}

export function accountUrl(authority){const u=new URL(authority.endpoint);if(u.protocol!=='https:'||u.username||u.password||u.search||u.hash||u.pathname!=='/v1/lease')throw Error('Некорректный адрес сервиса лицензий');return new URL('/account',u.origin).href;}
