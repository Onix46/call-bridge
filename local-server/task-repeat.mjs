const intervals=new Set(['daily','weekly','monthly']);
const localPattern=/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/;
const dateText=date=>date.toISOString().slice(0,10);

function formatter(zone){
 return new Intl.DateTimeFormat('sv-SE',{
  timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'
 });
}

function wallTime(format,time){
 const parts=Object.fromEntries(format.formatToParts(time).map(part=>[part.type,part.value]));
 return parts.year+'-'+parts.month+'-'+parts.day+'T'+parts.hour+':'+parts.minute;
}

export function cleanRepeat(value){
 if(!value||!intervals.has(value.interval)||typeof value.zone!=='string'||value.zone.length>80||typeof value.start!=='string')return null;
 const match=localPattern.exec(value.start);
 if(!match)return null;
 const date=new Date(value.start+'Z');
 if(!Number.isFinite(date.getTime())||date.toISOString().slice(0,16)!==value.start||+match[1]<2000||+match[1]>2099)return null;
 try{formatter(value.zone);}catch{return null;}
 return {interval:value.interval,start:value.start,zone:value.zone};
}

function slot(rule,index,format=formatter(rule.zone)){
 const date=new Date(rule.start+'Z');
 if(rule.interval==='monthly'){
  const anchor=date.getUTCDate();
  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth()+index);
  const end=new Date(date);
  end.setUTCMonth(end.getUTCMonth()+1,0);
  date.setUTCDate(Math.min(anchor,end.getUTCDate()));
 }else date.setUTCDate(date.getUTCDate()+index*(rule.interval==='weekly'?7:1));
 const due=dateText(date);
 const local=date.toISOString().slice(0,16);
 const naive=Date.parse(local+'Z');
 const candidates=[naive-86400000,naive,naive+86400000].map(time=>naive+time-Date.parse(wallTime(format,time)+'Z'));
 const exact=candidates.filter(time=>wallTime(format,time)===local);
 // Choose the earlier instance of an ambiguous time, or move forward across a DST gap.
 const dueAt=exact.length?Math.min(...exact):Math.min(...candidates.filter(time=>wallTime(format,time)>local));
 return {due,dueAt};
}

export function recurringSlot(rule,index){
 return slot(rule,index);
}

export function nextRecurring(series,latest,now){
 const format=formatter(series.rule.zone);
 const first=series.index+1;
 let index=first;
 let next=slot(series.rule,index,format);
 if(next.dueAt>now&&latest&&latest.dueAt>now&&latest.status!=='done')return null;
 if(next.dueAt<=now){
  const [year,month]=wallTime(format,now).slice(0,10).split('-').map(Number);
  const [startYear,startMonth]=series.rule.start.slice(0,10).split('-').map(Number);
  if(series.rule.interval==='monthly')index=Math.max(first,(year-startYear)*12+month-startMonth);
  else{
   const current=Date.parse(wallTime(format,now).slice(0,10)+'T00:00Z');
   const start=Date.parse(series.rule.start.slice(0,10)+'T00:00Z');
   index=Math.max(first,Math.floor((current-start)/(86400000*(series.rule.interval==='weekly'?7:1))));
  }
  next=slot(series.rule,index,format);
  if(index>first&&next.dueAt>now)next=slot(series.rule,--index,format);
 }
 return {...next,index};
}
