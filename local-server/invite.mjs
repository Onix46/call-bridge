export function phoneInvite(address,code,root){const u=new URL(address);if(u.protocol!=='https:'||!u.hostname||u.username||u.password||u.search||u.hash||u.pathname!=='/'||! /^[a-f0-9]{32}$/.test(code))throw Error('Некорректное приглашение');return JSON.stringify({v:1,kind:'phones',address:u.origin,code,...(root?{ca:root.raw.toString('base64')}:{})});}

export function workstationInvite(address,code){const p=JSON.parse(phoneInvite(address,code));p.kind='workstations';return JSON.stringify(p);}
