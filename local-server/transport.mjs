import {dirname,join} from 'node:path';
import http from 'node:http';
import https from 'node:https';
import {readFileSync} from 'node:fs';
import {X509Certificate} from 'node:crypto';
import {inspectTls} from './tls-status.mjs';
export function createTransport(handler,env=process.env){
 const bind=env.CALL_BRIDGE_BIND||'127.0.0.1';
 const cert=env.CALL_BRIDGE_TLS_CERT,key=env.CALL_BRIDGE_TLS_KEY;
 if(Boolean(cert)!==Boolean(key))throw Error('Both TLS certificate and key required');
 if(cert){
 const certificate=readFileSync(cert),privateKey=readFileSync(key);
 const tlsStatus=addresses=>inspectTls(certificate,privateKey,addresses);
 const leaf=new X509Certificate(certificate);
 const trustCertificate=()=>readMatchingRoot(leaf,join(dirname(cert),'callbridge-ca.cer'));
 const initial=tlsStatus([]);
 if(!initial.ok)throw Error(initial.reason);
 return {server:https.createServer({cert:certificate,key:privateKey,minVersion:'TLSv1.2'},handler),bind,secure:true,tlsStatus,trustCertificate};
 }
 if(!['127.0.0.1','::1'].includes(bind)&&env.CALL_BRIDGE_UNSAFE_TEST_ONLY!=='1')throw Error('TLS required for LAN; cleartext only with explicit isolated-test override');
 return {server:http.createServer(handler),bind,secure:false,tlsStatus:()=>({ok:false,reason:'Сертификат еще не настроен',addresses:[]})};
}

// Export only the public, self-signed root used by the active wizard certificate.
export function readMatchingRoot(leaf, path='callbridge-ca.cer', now=Date.now()){
 try{
  const root=new X509Certificate(readFileSync(path));
  if(!root.ca||!root.checkIssued(root)||!root.verify(root.publicKey))return null;
  if(Date.parse(root.validFrom)>now||Date.parse(root.validTo)<=now)return null;
  return leaf.checkIssued(root)&&leaf.verify(root.publicKey)?root:null;
 }catch{return null;}
}
