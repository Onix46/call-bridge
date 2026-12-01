import forge from 'node-forge';
import {randomBytes,X509Certificate,createPrivateKey} from 'node:crypto';
import {networkInterfaces} from 'node:os';
import {isIP} from 'node:net';
import {existsSync,writeFileSync,unlinkSync,mkdirSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
export function eligibleIp(ip,interfaces=networkInterfaces()){
 if(typeof ip!=='string'||isIP(ip)!==4)return false;
 const [a,b]=ip.split('.').map(Number);
 return (a===10||a===192&&b===168||a===172&&b>=16&&b<=31)&&Object.values(interfaces).flat().some(i=>i&&!i.internal&&i.address===ip);
}
export function generateLocalCertificate(ip,interfaces=networkInterfaces()){
 if(!eligibleIp(ip,interfaces))throw Error('Private IP must belong to this computer');
 const {pki}=forge;
 const rootKeys=pki.rsa.generateKeyPair({bits:3072,e:65537});
 const leafKeys=pki.rsa.generateKeyPair({bits:2048,e:65537});
 const now=Date.now();
 const make=(key,days)=>{const c=pki.createCertificate();c.publicKey=key;c.serialNumber='01'+randomBytes(15).toString('hex');c.validity.notBefore=new Date(now-300000);c.validity.notAfter=new Date(now+days*86400000);return c;};
 const root=make(rootKeys.publicKey,730);
 root.setSubject([{name:'commonName',value:'Call Bridge Local '+randomBytes(8).toString('hex')}]);
 root.setIssuer(root.subject.attributes);
 root.setExtensions([{name:'basicConstraints',cA:true,pathLenConstraint:0,critical:true},{name:'keyUsage',keyCertSign:true,critical:true},{name:'subjectKeyIdentifier'}]);
 root.sign(rootKeys.privateKey,forge.md.sha256.create());
 const leaf=make(leafKeys.publicKey,365);
 leaf.setSubject([{name:'commonName',value:ip}]);leaf.setIssuer(root.subject.attributes);
 leaf.setExtensions([{name:'basicConstraints',cA:false,critical:true},{name:'keyUsage',digitalSignature:true,keyEncipherment:true,critical:true},{name:'extKeyUsage',serverAuth:true},{name:'subjectAltName',altNames:[{type:7,ip}]}]);
 leaf.sign(rootKeys.privateKey,forge.md.sha256.create());
 const cert=pki.certificateToPem(leaf),key=pki.privateKeyToPem(leafKeys.privateKey),ca=Buffer.from(forge.asn1.toDer(pki.certificateToAsn1(root)).getBytes(),'binary');
 const x=new X509Certificate(cert),r=new X509Certificate(ca);
 if(!x.checkIP(ip)||!x.checkPrivateKey(createPrivateKey(key))||!x.verify(r.publicKey)||!r.ca||!r.verify(r.publicKey))throw Error('Generated certificate failed validation');
 return {cert,key,ca,fingerprint:r.fingerprint256};
}
export function prepareLocalCertificate(data,ip,interfaces=networkInterfaces()){
 const names=['tls-cert.pem','tls-key.pem','callbridge-ca.cer'];const paths=names.map(n=>join(data,n));
 mkdirSync(data,{recursive:true,mode:0o700});
 if(paths.some(p=>existsSync(p)))throw Error('Existing TLS files were not changed');
 const result=generateLocalCertificate(ip,interfaces),written=[];
 try{for(const [i,content] of [result.cert,result.key,result.ca].entries()){writeFileSync(paths[i],content,{flag:'wx',mode:0o600});written.push(paths[i]);}}
 catch(e){for(const p of written)unlinkSync(p);throw e;}
 return result.fingerprint;
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 try{if(process.argv.length!==4)throw Error('Usage: local-certificate.mjs DATA IP');console.log('CA SHA256: '+prepareLocalCertificate(process.argv[2],process.argv[3]));}
 catch(e){console.error(e.message);process.exitCode=1;}
}
