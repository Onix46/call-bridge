import {isIPv4} from 'node:net';
import {spawn} from 'node:child_process';
import {readFileSync,existsSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {validatedLanAddress} from './check-network.mjs';
export function launchEnvironment(data,base=process.env,validate=validatedLanAddress){
 const env={...base,CALL_BRIDGE_BIND:'127.0.0.1',CALL_BRIDGE_UNSAFE_TEST_ONLY:'',CALL_BRIDGE_TLS_CERT:'',CALL_BRIDGE_TLS_KEY:'',CALL_BRIDGE_DISCOVERY:''};
 if(!existsSync(join(data,'lan-enabled.json')))return env;
 try{const p=JSON.parse(readFileSync(join(data,'lan-enabled.json'),'utf8'));if(!isIPv4(p.address))throw Error('Invalid local address');const directory=p.tlsLayout==='per-address'?join(data,'network-'+p.address):data;env.CALL_BRIDGE_BIND=validate(directory,p.address);env.CALL_BRIDGE_TLS_CERT=join(directory,'tls-cert.pem');env.CALL_BRIDGE_TLS_KEY=join(directory,'tls-key.pem');if(existsSync(join(data,'enable-discovery.flag')))env.CALL_BRIDGE_DISCOVERY='1';}catch{console.error('LAN configuration invalid; loopback only.');}
 return env;
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const env=launchEnvironment(process.cwd());
 if(process.argv.includes('--tray')){
  // The tray owns stdin. Its exit also stops the gateway if Windows terminates it unexpectedly.
  process.stdin.once('end',()=>process.exit(0));
  process.stdin.resume();
  Object.assign(process.env,env,{CALL_BRIDGE_OPEN_ADMIN:''});
  if(!existsSync('local-config.json'))await import('./init.mjs');
  await import('./server.mjs');
 }else{
  const child=spawn(process.execPath,[fileURLToPath(new URL('./server.mjs',import.meta.url))],{cwd:process.cwd(),env,stdio:'inherit'});
  child.on('error',()=>{process.exitCode=1;});child.on('exit',code=>{process.exitCode=code??1;});
 }
}
