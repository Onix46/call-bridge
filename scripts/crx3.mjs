import {createHash,createPrivateKey,createPublicKey,sign,verify,generateKeyPairSync} from 'node:crypto';
import {readFileSync,writeFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
function varint(n){const b=[];while(n>127){b.push((n&127)|128);n=Math.floor(n/128);}b.push(n);return Buffer.from(b);}
function field(n,data){return Buffer.concat([varint(n*8+2),varint(data.length),data]);}
function little(n){const b=Buffer.alloc(4);b.writeUInt32LE(n);return b;}
const magic=Buffer.from('Cr24'),context=Buffer.from('CRX3 SignedData\0');
export function packCrx(zip,privateKey){
 const key=createPrivateKey(privateKey);if(key.asymmetricKeyType!=='rsa'||key.asymmetricKeyDetails.modulusLength<2048)throw Error('RSA 2048+ required');
 if(zip.subarray(0,4).toString('hex')!=='504b0304')throw Error('ZIP required');
 const pub=createPublicKey(key).export({type:'spki',format:'der'}),id=createHash('sha256').update(pub).digest().subarray(0,16);
 const signed=field(1,id),message=Buffer.concat([context,little(signed.length),signed,zip]);
 const signature=sign('sha256',message,key);
 const proof=Buffer.concat([field(1,pub),field(2,signature)]),header=Buffer.concat([field(2,proof),field(10000,signed)]);
 return Buffer.concat([magic,little(3),little(header.length),header,zip]);
}
function fields(buf){let p=0;const out=new Map();function read(){let v=0,s=0;for(;;){if(p>=buf.length||s>28)throw Error('Invalid protobuf');const b=buf[p++];v+=(b&127)*2**s;if(!(b&128))return v;s+=7;}}while(p<buf.length){const tag=read();if(tag%8!==2)throw Error('Invalid field');const n=read();if(p+n>buf.length||out.has(tag/8|0))throw Error('Invalid length or duplicate');out.set(tag/8|0,buf.subarray(p,p+n));p+=n;}return out;}
export function verifyCrx(crx){try{if(!crx.subarray(0,4).equals(magic)||crx.readUInt32LE(4)!==3)return false;const n=crx.readUInt32LE(8);if(n>65536||12+n>=crx.length)return false;const header=fields(crx.subarray(12,12+n)),proof=fields(header.get(2)),signed=header.get(10000),id=fields(signed).get(1),pub=proof.get(1),signature=proof.get(2),zip=crx.subarray(12+n);if(id.length!==16||!id.equals(createHash('sha256').update(pub).digest().subarray(0,16))||zip.subarray(0,4).toString('hex')!=='504b0304')return false;return verify('sha256',Buffer.concat([context,little(signed.length),signed,zip]),createPublicKey({key:pub,format:'der',type:'spki'}),signature);}catch{return false;}}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){const [input,output]=process.argv.slice(2);if(!input||!output)throw Error('Usage: node scripts/crx3.mjs input.zip output.crx');const {privateKey}=generateKeyPairSync('rsa',{modulusLength:2048,privateKeyEncoding:{type:'pkcs8',format:'pem'},publicKeyEncoding:{type:'spki',format:'pem'}});const crx=packCrx(readFileSync(input),privateKey);if(!verifyCrx(crx))throw Error('CRX signature verification failed');writeFileSync(output,crx,{flag:'wx'});console.log('Test CRX3 created; ephemeral identity, not for production updates');}
