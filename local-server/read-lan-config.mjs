import {readFileSync} from 'node:fs';import {join} from 'node:path';import {validatedLanAddress} from './check-network.mjs';
try{const data=process.argv[2];const {address}=JSON.parse(readFileSync(join(data,'lan-enabled.json'),'utf8'));console.log(validatedLanAddress(data,address));}catch{console.error('LAN configuration invalid; loopback only.');}
