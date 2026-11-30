import {verify,createPublicKey} from 'node:crypto';
export function verifyLease(envelope,{publicKey,installation,seat,now=Math.floor(Date.now()/1000)}){
 try{
 if(typeof envelope?.payload!=='string'||typeof envelope?.signature!=='string'||envelope.payload.length>4096||envelope.signature.length>128)return false;
 const payload=Buffer.from(envelope.payload,'base64'),sig=Buffer.from(envelope.signature,'base64');
 const key=createPublicKey(publicKey);if(key.asymmetricKeyType!=='ed25519'||sig.length!==64||!verify(null,payload,key,sig))return false;
 const p=JSON.parse(payload.toString('utf8'));
 return p.v===1&&p.aud==='call-bridge-seat'&&p.installation===installation&&p.seat===seat&&Number.isSafeInteger(p.iat)&&Number.isSafeInteger(p.exp)&&p.iat<=now+60&&p.exp>now&&p.exp>p.iat&&p.exp-p.iat<=86400;
 }catch{return false;}
}
