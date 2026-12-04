// Local read state; never stores message bodies or attachments.
const MAX_TRACKED_MESSAGES=10000;
export function reconcileUnread(previous,messages,self,peers,snapshot){
 const incoming=messages.filter(m=>(m.group?m.from!==self:m.to===self)&&typeof m.id==='string'&&typeof m.from==='string');
 const read=new Set(Array.isArray(previous?.read)?previous.read:[]);
 for(const message of incoming)if(message.readAt)read.add(message.id);
 const allowed=peers?new Set(peers.map(peer=>peer.id)):null;
 const unread=new Map();
 const known=Array.isArray(snapshot)?snapshot:(previous?.unread??[]);
 for(const message of [...known,...incoming]){
  if(typeof message?.id!=='string'||typeof message.from!=='string')continue;
  const peer=message.group?message.to:message.from;
  if(!read.has(message.id)&&(!allowed||allowed.has(peer)))unread.set(message.id,{id:message.id,from:peer});
 }
 return {read:[...read].slice(-MAX_TRACKED_MESSAGES),unread:[...unread.values()].slice(-MAX_TRACKED_MESSAGES)};
}
export function markPeerRead(previous,peer,ids){
 const selected=new Set(ids);
 const marked=previous.unread.filter(m=>m.from===peer&&selected.has(m.id));
 return {read:[...new Set([...previous.read,...marked.map(m=>m.id)])].slice(-MAX_TRACKED_MESSAGES),unread:previous.unread.filter(m=>m.from!==peer||!selected.has(m.id))};
}

