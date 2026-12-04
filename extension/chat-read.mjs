// Local read state; never stores message bodies or attachments.
export function reconcileUnread(previous,messages,self,peers){
 const incoming=messages.filter(m=>(m.group?m.from!==self:m.to===self)&&typeof m.id==='string'&&typeof m.from==='string');
 const read=new Set(Array.isArray(previous?.read)?previous.read:[]);
 for(const message of incoming)if(message.readAt)read.add(message.id);
 const allowed=peers?new Set(peers.map(peer=>peer.id)):null;
 const unread=new Map();
 for(const message of [...(previous?.unread??[]),...incoming]){
  const peer=message.group?message.to:message.from;
  if(!read.has(message.id)&&(!allowed||allowed.has(peer)))unread.set(message.id,{id:message.id,from:peer});
 }
 return {read:[...read].slice(-5000),unread:[...unread.values()].slice(-5000)};
}
export function markPeerRead(previous,peer,ids){
 const selected=new Set(ids);
 const marked=previous.unread.filter(m=>m.from===peer&&selected.has(m.id));
 return {read:[...new Set([...previous.read,...marked.map(m=>m.id)])].slice(-5000),unread:previous.unread.filter(m=>m.from!==peer||!selected.has(m.id))};
}

