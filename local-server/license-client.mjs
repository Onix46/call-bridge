import {verifyLease} from './license.mjs';
import {createHash} from 'node:crypto';
export function seatId(id){const h=createHash('sha256').update('callbridge-seat:'+id).digest('hex');return h.slice(0,8)+'-'+h.slice(8,12)+'-4'+h.slice(13,16)+'-8'+h.slice(17,20)+'-'+h.slice(20,32);}
export function createLicenseClient(settings,{request=fetch,now=()=>Math.floor(Date.now()/1000)}={}){
 const endpoint=new URL(settings.endpoint);
 if(endpoint.protocol!=='https:'||endpoint.username||endpoint.password||endpoint.search||endpoint.hash||endpoint.pathname!=='/v1/lease')throw Error('Invalid license endpoint');
 const leases=new Map(),pending=new Map();
 const valid=id=>verifyLease(leases.get(id),{publicKey:settings.publicKey,installation:settings.installation,seat:seatId(id),now:now()});
 async function renew(id){
  if(pending.has(id))return pending.get(id);
  const task=(async()=>{try{
   const r=await request(endpoint.href,{method:'POST',redirect:'error',signal:AbortSignal.timeout(8000),headers:{Authorization:'Bearer '+settings.token,'Content-Type':'application/json'},body:JSON.stringify({seat:seatId(id)})});
   if(r.status===401||r.status===403){leases.delete(id);return false;}
   if(!r.ok)return valid(id);
   const e=await r.json();if(!verifyLease(e,{publicKey:settings.publicKey,installation:settings.installation,seat:seatId(id),now:now()}))return valid(id);
   leases.set(id,e);return true;
  }catch{return valid(id);}})();
  pending.set(id,task);try{return await task;}finally{pending.delete(id);}
 }
 async function accountEmail() {
  try {
   const url = new URL('/v1/installation/account', endpoint);
   const response = await request(url.href, {
    method: 'GET',
    redirect: 'error',
    signal: AbortSignal.timeout(3000),
    headers: {Authorization: 'Bearer '+settings.token},
   });
   if (!response.ok) return null;
   const {email} = await response.json();
   return typeof email === 'string' && email.length > 0 && email.length <= 254 ? email : null;
  } catch {
   return null;
  }
 }
 return {valid,renew,accountEmail};
}
