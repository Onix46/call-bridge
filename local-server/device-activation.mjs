import {randomBytes,createHash} from 'node:crypto';
import {accountUrl} from './activation.mjs';
export function deviceActivation(authority,{request=fetch,now=Date.now}={}){
 const origin=new URL(accountUrl(authority)).origin;let pending=null;
 async function post(path,body){return request(origin+path,{method:'POST',redirect:'error',signal:AbortSignal.timeout(8000),headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});}
 return {
 async start(){const verifier=randomBytes(32).toString('hex');const r=await post('/v1/device/start',{challenge:createHash('sha256').update(verifier).digest('hex')});if(!r.ok)throw Error('Автоматический вход недоступен');const {id}=await r.json();if(typeof id!=='string'||!/^[a-f0-9]{64}$/.test(id))throw Error('Некорректный запрос');pending={id,verifier,expires:now()+600000};return {url:origin+'/device?id='+id,check:id.slice(-8)};},
 async poll(){if(!pending||pending.expires<=now()){pending=null;throw Error('Запрос истек');}const r=await post('/v1/device/poll',{id:pending.id,verifier:pending.verifier});if(r.status===202)return null;if(!r.ok)throw Error('Подключение не подтверждено');const a=await r.json();if(typeof a.installation!=='string'||!/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(a.installation)||typeof a.token!=='string'||!/^[a-f0-9]{64}$/.test(a.token))throw Error('Некорректный ответ');pending=null;return {...authority,installation:a.installation,token:a.token};}
 };
}
