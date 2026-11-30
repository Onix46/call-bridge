import {readFileSync,writeFileSync} from 'node:fs';
import {createPublicKey} from 'node:crypto';
export function validateAuthority(raw){
 const a=JSON.parse(raw);
 if(Object.keys(a).sort().join(',')!=='endpoint,publicKey'||a.endpoint!=='https://xn--80ab3bgmd.xn--p1ai/v1/lease'||typeof a.publicKey!=='string'||!a.publicKey.startsWith('-----BEGIN PUBLIC KEY-----'))throw Error('Invalid approved authority');
 const k=createPublicKey(a.publicKey);if(k.asymmetricKeyType!=='ed25519')throw Error('Invalid public signing key');
 return {endpoint:a.endpoint,publicKey:k.export({type:'spki',format:'pem'})};
}
if(process.argv[2]&&process.argv[3])writeFileSync(process.argv[3],JSON.stringify(validateAuthority(readFileSync(process.argv[2],'utf8')),null,2)+'\n',{flag:'wx'});
