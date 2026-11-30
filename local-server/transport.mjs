import http from 'node:http';
import https from 'node:https';
import {readFileSync} from 'node:fs';
export function createTransport(handler,env=process.env){
 const bind=env.CALL_BRIDGE_BIND||'127.0.0.1';
 const cert=env.CALL_BRIDGE_TLS_CERT,key=env.CALL_BRIDGE_TLS_KEY;
 if(Boolean(cert)!==Boolean(key))throw Error('Both TLS certificate and key required');
 if(cert)return {server:https.createServer({cert:readFileSync(cert),key:readFileSync(key),minVersion:'TLSv1.2'},handler),bind,secure:true};
 if(!['127.0.0.1','::1'].includes(bind)&&env.CALL_BRIDGE_UNSAFE_TEST_ONLY!=='1')throw Error('TLS required for LAN; cleartext only with explicit isolated-test override');
 return {server:http.createServer(handler),bind,secure:false};
}
