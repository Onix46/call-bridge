import {randomBytes,createHash} from 'node:crypto';
const digest=s=>createHash('sha256').update(s).digest('hex');
export function pairingStore({now=Date.now,ttl=300000}={}){
 const entries=new Map();
 const purge=()=>{for(const [k,v] of entries)if(v.expires<=now())entries.delete(k);};
 return {
 issue(kind,device){purge();if(!['phones','workstations'].includes(kind)||!device||device.enabled===false)throw Error('Device unavailable');for(const [k,v] of entries)if(v.id===device.id&&v.kind===kind)entries.delete(k);if(entries.size>=1000)throw Error('Too many pending codes');const code=randomBytes(16).toString('hex');entries.set(digest(code),{kind,id:device.id,token:device.token,expires:now()+ttl});return {code,expiresIn:Math.floor(ttl/1000)};},
 consume(code,kind,config){purge();if(typeof code!=='string'||!/^[a-f0-9]{32}$/.test(code))return null;const k=digest(code),v=entries.get(k);if(!v||v.kind!==kind)return null;entries.delete(k);const d=config[kind]?.find(x=>x.id===v.id&&x.enabled!==false&&x.token===v.token);return d?{token:d.token}:null;},
 invalidate(){entries.clear();}
 };
}
