import {isIP} from 'node:net';
export function discoveryAddresses(addresses){
 return [...new Set(addresses.filter(a=>{try{const u=new URL(a);return u.protocol==='https:'&&u.port==='8765'&&u.pathname==='/'&&!u.username&&!u.password&&!u.search&&!u.hash&&isIP(u.hostname)===4&&/^(10\.|192\.168\.|172\.(1[6-9]|2[0-9]|3[01])\.)/.test(u.hostname);}catch{return false;}}))];
}
export function discoveryRecord(secure,addresses){return secure?{service:'call-bridge',version:1,addresses:discoveryAddresses(addresses)}:null;}
