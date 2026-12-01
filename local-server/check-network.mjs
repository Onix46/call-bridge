import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {networkInterfaces} from 'node:os';
import {discoveryAddresses} from './discovery.mjs';
import {readFileSync} from 'node:fs';
import {X509Certificate} from 'node:crypto';
import {readMatchingRoot} from './transport.mjs';
import {readTlsStatus} from './tls-status.mjs';
export function validatedLanAddress(data,address,interfaces=networkInterfaces()){
 const candidates=discoveryAddresses(['https://'+address+':8765']);
 if(candidates.length!==1||!Object.values(interfaces).flat().some(i=>i&&!i.internal&&i.address===address))throw Error('Private LAN address is not assigned to this computer');
 const tls=readTlsStatus(join(data,'tls-cert.pem'),join(data,'tls-key.pem'),candidates);
 if(!tls.ok||!tls.addresses.length)throw Error('Valid TLS certificate with matching IP SAN and key required');
 return address;
}
export function validatedLocalRoot(data,address,interfaces){
 validatedLanAddress(data,address,interfaces);
 const leaf=new X509Certificate(readFileSync(join(data,'tls-cert.pem')));
 const root=readMatchingRoot(leaf,join(data,'callbridge-ca.cer'));
 if(!root||!/^CN=Call Bridge Local [a-f0-9]{16}$/.test(root.subject))throw Error('Missing matching Call Bridge local CA');
 return root;
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url&&process.argv[2]&&process.argv[3]){
 try{
  const [, , data,address,mode]=process.argv;
  if(mode==='--trust-root'){
   const root=validatedLocalRoot(data,address);
   console.log(JSON.stringify({fingerprint:root.fingerprint256,certificate:root.raw.toString('base64')}));
  }else if(!mode){
   console.log(validatedLanAddress(data,address));
  }else throw Error('Unknown network check mode');
 }catch(e){console.error(e.message);process.exitCode=1;}
}
