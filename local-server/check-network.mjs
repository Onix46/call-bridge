import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {networkInterfaces} from 'node:os';
import {discoveryAddresses} from './discovery.mjs';
import {readTlsStatus} from './tls-status.mjs';
export function validatedLanAddress(data,address,interfaces=networkInterfaces()){
 const candidates=discoveryAddresses(['https://'+address+':8765']);
 if(candidates.length!==1||!Object.values(interfaces).flat().some(i=>i&&!i.internal&&i.address===address))throw Error('Private LAN address is not assigned to this computer');
 const tls=readTlsStatus(join(data,'tls-cert.pem'),join(data,'tls-key.pem'),candidates);
 if(!tls.ok||!tls.addresses.length)throw Error('Valid TLS certificate with matching IP SAN and key required');
 return address;
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url&&process.argv[2]&&process.argv[3]){try{console.log(validatedLanAddress(process.argv[2],process.argv[3]));}catch(e){console.error(e.message);process.exitCode=1;}}
