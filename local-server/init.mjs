import {randomBytes} from 'node:crypto';
import {writeFileSync} from 'node:fs';
const device=(id,name)=>({id,name,token:randomBytes(32).toString('hex')});
const phones=[device('p1','Общий телефон'),device('p2','Отдел продаж')],workstations=[device('w1','Менеджер 1'),device('w2','Менеджер 2')];
writeFileSync('local-config.json',JSON.stringify({phones,workstations,routes:[{phone:'p1',workstation:'w1'},{phone:'p1',workstation:'w2'},{phone:'p2',workstation:'w1'}]},null,2),{flag:'wx',mode:0o600});
console.log('Создан local-config.json. Не отправляйте файл третьим лицам.');