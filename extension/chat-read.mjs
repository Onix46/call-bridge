// Local read state; never stores message bodies or attachments.
export function reconcileUnread(previous,messages,self){
 const incoming=messages.filter(m=>m.to===self&&typeof m.id==='string'&&typeof m.from==='string');
 const read=new Set(Array.isArray(previous?.read)?previous.read:[]);
 return {read:[...read].slice(-5000),unread:incoming.filter(m=>!read.has(m.id)).map(({id,from})=>({id,from})).slice(-100)};
}
export function markPeerRead(previous,peer,ids){
 const selected=new Set(ids);
 const marked=previous.unread.filter(m=>m.from===peer&&selected.has(m.id));
 return {read:[...new Set([...previous.read,...marked.map(m=>m.id)])].slice(-5000),unread:previous.unread.filter(m=>!marked.some(x=>x.id===m.id))};
}
