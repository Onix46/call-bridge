export function parseGateway(value){const u=new URL(value.trim());if(!['https:','http:','ws:','wss:'].includes(u.protocol)||u.username||u.password||u.search||u.hash||!['/','/ws'].includes(u.pathname))throw Error('Проверьте адрес шлюза');const secure=['https:','wss:'].includes(u.protocol);if(!secure&&!['127.0.0.1','localhost'].includes(u.hostname))throw Error('Для сети требуется HTTPS');const address=new URL(u.href);address.protocol=secure?'wss:':'ws:';address.pathname='/ws';const pair=new URL(u.href);pair.protocol=secure?'https:':'http:';pair.pathname='/pair';return {address:address.href,pair:pair.href,permission:pair.protocol+'//'+pair.hostname+'/*'};}
export function appendCall(calls,event){if(typeof event.id!=='string'||!event.id||calls.some(c=>c.id===event.id))return calls;return [event,...calls].slice(0,20);}
export function parseInvite(value){try{if(typeof value!=='string'||value.length>2048)throw Error();const p=JSON.parse(value);if(p.v!==1||p.kind!=='workstations'||typeof p.address!=='string'||typeof p.code!=='string'||!/^[a-f0-9]{32}$/.test(p.code))throw Error();const u=new URL(p.address);if(u.protocol!=='https:'||u.username||u.password||u.search||u.hash||u.pathname!=='/')throw Error();return {address:u.origin,code:p.code};}catch{throw Error('Некорректное приглашение рабочего места');}}

export async function probeGateway(value,{request=fetch}={}){const g=parseGateway(value);if(!g.pair.startsWith('https:'))throw Error('Для проверки требуется HTTPS');const r=await request(new URL('/health',g.pair).href,{method:'GET',redirect:'error',credentials:'omit',cache:'no-store',signal:AbortSignal.timeout(5000)});if(!r.ok)throw Error('Сервер не отвечает');const j=await r.json();if(j.service!=='call-bridge'||j.version!==1)throw Error('Неизвестный сервер');return true;}

export function connectionScreen({address,token,editing=false}){return typeof address==='string'&&address.length>0&&typeof token==='string'&&/^[a-f0-9]{64}$/.test(token)?'workspace':editing?'setup':'welcome';}

export function connectionProblem({opened,ready,code,reason}) {
 if(code===1008&&reason==='License unavailable')return 'license';
 if(code===1008)return 'credentials';
 if(!opened)return 'transport';
 return ready?'disconnected':'timeout';
}
