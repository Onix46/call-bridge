import {X509Certificate,createPrivateKey} from 'node:crypto';
import {readFileSync} from 'node:fs';
export function inspectTls(cert,key,addresses=[],now=Date.now()){
 try{
 const x=new X509Certificate(cert);const k=createPrivateKey(key);
 if(!x.checkPrivateKey(k))return {ok:false,reason:'Ключ не соответствует сертификату',addresses:[]};
 if(Date.parse(x.validFrom)>now||Date.parse(x.validTo)<=now)return {ok:false,reason:'Срок действия сертификата не подходит',addresses:[]};
 const matched=addresses.filter(address=>{try{const u=new URL(address);return !!x.checkIP(u.hostname);}catch{return false;}});
 return {ok:true,expires:x.validTo,fingerprint:x.fingerprint256,addresses:matched};
 }catch{return {ok:false,reason:'Не удалось прочитать сертификат или ключ',addresses:[]};}
}
export function readTlsStatus(certPath,keyPath,addresses){
 if(!certPath||!keyPath)return {ok:false,reason:'Сертификат еще не настроен',addresses:[]};
 try{return inspectTls(readFileSync(certPath),readFileSync(keyPath),addresses);}catch{return {ok:false,reason:'Файлы сертификата недоступны',addresses:[]};}
}
