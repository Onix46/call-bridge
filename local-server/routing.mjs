import { timingSafeEqual } from 'node:crypto';
export function sameToken(a,b) {
 if(typeof a!=='string'||typeof b!=='string'||b.length<32)return false;
 const x=Buffer.from(a),y=Buffer.from(b);return x.length===y.length&&timingSafeEqual(x,y);
}
export function authenticate(devices, token){return devices.find(d=>d.enabled!==false&&sameToken(token,d.token));}
export function recipients(config, sourceId){return config.workstations.filter(w=>w.enabled!==false&&config.routes.some(r=>r.phone===sourceId&&r.workstation===w.id)).map(w=>w.id);}
export function normalize(value){let n=String(value??'').replace(/\D/g,'');if(n.length===11&&n[0]==='8')n='7'+n.slice(1);if(n.length===10)n='7'+n;return n;}
export function validate(config){
 for(const list of [config.phones,config.workstations]){
 if(!Array.isArray(list))throw Error('Invalid devices');
 for(const d of list)if(!d.id||typeof d.token!=='string'||d.token.length<32)throw Error('Invalid device credentials');
 }
 const all=[...config.phones,...config.workstations];
 if(new Set(all.map(d=>d.token)).size!==all.length||new Set(all.map(d=>d.id)).size!==all.length)throw Error('Duplicate device');
 if(!Array.isArray(config.routes)||config.routes.some(r=>!config.phones.some(p=>p.id===r.phone)||!config.workstations.some(w=>w.id===r.workstation)))throw Error('Invalid route');
 return config;
}
