import {randomBytes,randomUUID} from 'node:crypto';
import {validate} from './routing.mjs';
export function changeConfig(original,action){
 const c=structuredClone(original);
 if(!['phones','workstations'].includes(action.kind)&&action.op!=='routes')throw Error('Неверный тип');
 const list=c[action.kind];
 if(action.op==='add'){
 const name=String(action.name||'').trim();if(!name||name.length>100)throw Error('Введите название');
 list.push({id:randomUUID(),name,token:randomBytes(32).toString('hex'),enabled:true});
 }else if(action.op==='routes'){
 if(!Array.isArray(action.routes))throw Error('Неверные маршруты');
 c.routes=action.routes.map(r=>({phone:r.phone,workstation:r.workstation}));
 }else{
 const d=list.find(x=>x.id===action.id);if(!d)throw Error('Устройство не найдено');
 if(action.op==='toggle')d.enabled=d.enabled===false;
 else if(action.op==='rotate')d.token=randomBytes(32).toString('hex');
 else if(action.op==='rename'){const name=String(action.name||'').trim();if(!name||name.length>100)throw Error('Введите название');d.name=name;}
 else if(action.op==='delete'){c[action.kind]=list.filter(x=>x.id!==d.id);c.routes=c.routes.filter(r=>r.phone!==d.id&&r.workstation!==d.id);}
 else throw Error('Неверная операция');
 }
 return validate(c);
}
