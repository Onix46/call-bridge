import {Bonjour} from 'bonjour-service';
import {discoveryAddresses} from './discovery.mjs';
export function advertisementOptions(addresses){return discoveryAddresses(addresses).map(address=>{const ip=new URL(address).hostname;return {name:'Call Bridge '+ip,type:'callbridge',protocol:'tcp',port:8765,txt:{v:'1',ip}};});}
export function advertise(addresses,{create=ip=>new Bonjour({interface:ip},()=>{})}={}){
 const instances=[];
 for(const options of advertisementOptions(addresses)){let b;try{b=create(options.txt.ip);instances.push(b);b.publish(options);}catch{try{b?.destroy();}catch{}}}
 return ()=>{for(const b of instances)try{b.destroy();}catch{}};
}
