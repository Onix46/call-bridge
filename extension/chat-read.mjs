// Local read state; never stores message bodies or attachments.
export function reconcileUnread(previous,messages,self,peers){
 const incoming=messages.filter(m=>m.to===self&&typeof m.id==='string'&&typeof m.from==='string');
 const read=new Set(Array.isArray(previous?.read)?previous.read:[]);
 for(const message of incoming)if(message.readAt)read.add(message.id);
 const allowed=peers?new Set(peers.map(peer=>peer.id)):null;
 const unread=new Map();
 for(const message of [...(previous?.unread??[]),...incoming]){
  if(!read.has(message.id)&&(!allowed||allowed.has(message.from)))unread.set(message.id,{id:message.id,from:message.from});
 }
 return {read:[...read].slice(-5000),unread:[...unread.values()].slice(-5000)};
}
export function markPeerRead(previous,peer,ids){
 const selected=new Set(ids);
 const marked=previous.unread.filter(m=>m.from===peer&&selected.has(m.id));
 return {read:[...new Set([...previous.read,...marked.map(m=>m.id)])].slice(-5000),unread:previous.unread.filter(m=>m.from!==peer||!selected.has(m.id))};
}
