import http from 'node:http';
import https from 'node:https';
import {readFileSync} from 'node:fs';
import {inspectTls} from './tls-status.mjs';
export function createTransport(handler,env=process.env){
 const bind=env.CALL_BRIDGE_BIND||'127.0.0.1';
 const cert=env.CALL_BRIDGE_TLS_CERT,key=env.CALL_BRIDGE_TLS_KEY;
 if(Boolean(cert)!==Boolean(key))throw Error('Both TLS certificate and key required');
 if(cert){
 const certificate=readFileSync(cert),privateKey=readFileSync(key);
 const tlsStatus=addresses=>inspectTls(certificate,privateKey,addresses);
 const initial=tlsStatus([]);
 if(!initial.ok)throw Error(initial.reason);
 return {server:https.createServer({cert:certificate,key:privateKey,minVersion:'TLSv1.2'},handler),bind,secure:true,tlsStatus};
 }
 if(!['127.0.0.1','::1'].includes(bind)&&env.CALL_BRIDGE_UNSAFE_TEST_ONLY!=='1')throw Error('TLS required for LAN; cleartext only with explicit isolated-test override');
 return {server:http.createServer(handler),bind,secure:false,tlsStatus:()=>({ok:false,reason:'Сертификат еще не настроен',addresses:[]})};
}
