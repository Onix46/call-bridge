const liveStates=new Set(['ringing','active','other']);
const nextActions={ringing:new Set(['answer','reject']),active:new Set(['hangup'])};
const leaseMs=6000;
const commandMs=4000;

export function callControl({publish,phoneAllowed,seatAllowed,clock=Date.now}){
 const calls=new Map();
 function sweep(){
  const time=clock();
  for(const [id,call] of calls){
   if(!phoneAllowed(call.phone)||time-call.seen>=leaseMs){
    calls.delete(id);
    publish(call.phone.id,{id,state:'unavailable'});
   }else if(call.command&&time>=call.command.expires){
    call.command=null;
    publish(call.phone.id,{id,state:call.state});
   }
  }
 }
 return {
  poll(phone,entries){
   sweep();
   const commands=[];
   for(const entry of entries){
    const id=phone.id+':'+entry.id;
    const previous=calls.get(id);
    if(entry.state==='ended'){
     if(previous){calls.delete(id);publish(phone.id,{id,state:'ended'});}
     continue;
    }
    const call=previous??{phone,command:null};
    const oldState=call.state,oldCommand=call.command;
    call.state=entry.state;
    call.seen=clock();
    if(call.command&&!nextActions[call.state]?.has(call.command.action))call.command=null;
    calls.set(id,call);
    if(oldState!==call.state||oldCommand!==call.command)publish(phone.id,{id,state:call.state,pending:Boolean(call.command)});
    if(call.command&&entry.applied!==call.command.id&&seatAllowed(call.command.seat,phone.id)){
     commands.push({call:entry.id,id:call.command.id,action:call.command.action});
    }
   }
   return commands;
  },
  request(seat,id,action,requestId){
   sweep();
   const call=calls.get(id);
   if(!call||!seatAllowed(seat,call.phone.id)||call.command||!nextActions[call.state]?.has(action))return false;
   call.command={seat,id:requestId,action,expires:clock()+commandMs};
   publish(call.phone.id,{id,state:call.state,pending:true});
   return true;
  },
  forSeat(seat){
   sweep();
   return [...calls].filter(([,call])=>seatAllowed(seat,call.phone.id))
    .map(([id,call])=>({id,state:call.state,pending:Boolean(call.command)}));
  },
  sweep,
  clear(){calls.clear();}
 };
}

export function validCallStates(entries){
 const ids=new Set();
 return Array.isArray(entries)&&entries.length<=16&&entries.every(entry=>{
  if(!entry||typeof entry.id!=='string'||!/^[a-f0-9-]{36}$/.test(entry.id)||ids.has(entry.id)||
     !(liveStates.has(entry.state)||entry.state==='ended')||
     (entry.applied!==undefined&&(typeof entry.applied!=='string'||!/^[a-f0-9-]{36}$/.test(entry.applied))))return false;
  ids.add(entry.id);
  return true;
 });
}
