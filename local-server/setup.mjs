import {networkInterfaces} from 'node:os';
export function setupStatus({config,secure,bind,activated,configured,connectedSeats,excelLoaded,addresses=networkInterfaces()}){
 const localOnly=['127.0.0.1','::1'].includes(bind);
 const candidates=localOnly?[]:[...new Set(Object.values(addresses).flat().filter(a=>a&&!a.internal&&(a.family==='IPv4'||a.family===4)&&(bind==='0.0.0.0'||bind===a.address)).map(a=>'https://'+a.address+':8765'))];
 return {activated,configured,secure,localOnly,addresses:secure?candidates:[],phones:config.phones.filter(x=>x.enabled!==false).length,seats:config.workstations.filter(x=>x.enabled!==false).length,routes:config.routes.length,connectedSeats,excelLoaded};
}
