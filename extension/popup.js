import {parseGateway,parseInvite,probeGateway,connectionScreen,checkWidgetUpdate,pilotWidgetDownloads,callWindowSize,callFieldOptions,fieldVisible,displayedCallFields} from './widget.mjs';
const el=id=>document.getElementById(id),msg=s=>el('message').textContent=s;
let editing=false,busy=false;
let windowMode=location.hash==='#call-window-mini'?'mini':'full';
const chatWindow=location.hash==='#chat-window';
if(chatWindow){document.body.classList.add('chat-window');document.title='Call Bridge · Сообщения';}
const callWindow=location.hash==='#call-window'||location.hash==='#call-window-mini';
function updateWindowMode(){
 document.body.classList.toggle('mini-window',windowMode==='mini');
 el('toggleCallWindow').textContent=windowMode==='mini'?'Развернуть':'Свернуть';
}
if(callWindow){
 document.body.classList.add('call-window');
 document.title='Call Bridge · Входящие звонки';
 updateWindowMode();
 el('toggleCallWindow').hidden=false;
 el('toggleCallWindow').onclick=async()=>{
  const button=el('toggleCallWindow');
  button.disabled=true;
  try{
   const next=windowMode==='mini'?'full':'mini';
   const current=await chrome.windows.getCurrent();
   if(current.state!=='normal')await chrome.windows.update(current.id,{state:'normal'});
   await chrome.windows.update(current.id,callWindowSize(next));
   windowMode=next;
   history.replaceState(null,'',next==='mini'?'#call-window-mini':'#call-window');
   updateWindowMode();
   msg('');
   await render();
   if(next==='mini')window.scrollTo(0,0);
  }catch{msg('Не удалось изменить размер окна.');}
  finally{button.disabled=false;}
 };
 el('hideCallWindow').hidden=false;
 el('hideCallWindow').onclick=async()=>{
  try{
   const current=await chrome.windows.getCurrent();
   await chrome.windows.remove(current.id);
  }catch{window.close();}
 };
}
el('openCallWindow').onclick=async()=>{
 try{
  const result=await chrome.runtime.sendMessage({type:'open-call-window'});
  if(!result?.ok)throw Error();
 }catch{msg('Не удалось открыть окно звонков.');}
};
el('openChatWindow').onclick=async()=>{
 try{const result=await chrome.runtime.sendMessage({type:'open-chat-window'});if(!result?.ok)throw Error();}
 catch{msg('Не удалось открыть переписку.');}
};
function node(tag,text,cls){const e=document.createElement(tag);if(text!==undefined)e.textContent=text;if(cls)e.className=cls;return e;}
async function screen(){
 const {address,token}=await chrome.storage.local.get(['address','token']);
 const {connected,connectionProblem}=await chrome.storage.session.get(['connected','connectionProblem']);
 const explanations={
  license:'Сервер отклонил лицензию рабочего места. В личном кабинете проверьте срок подписки и свободные места.',
  credentials:'Сервер отклонил ключ рабочего места. Проверьте, что это место включено, и создайте новое приглашение.',
  transport:'Виджет не смог открыть защищённое соединение с сервером. Проверьте, что сервер запущен и браузер доверяет его сертификату.',
  timeout:'Сервер открыл соединение, но не подтвердил рабочее место. Попробуйте подключиться ещё раз.',
  disconnected:'Соединение с сервером прервалось. Виджет попробует подключиться снова.'
 };
 el('connectionProblem').textContent=explanations[connectionProblem]||'Виджет подключается к серверу…';
 const mode=connectionScreen({address,token,editing});
 for(const id of ['welcome','setup','workspace'])el(id).hidden=id!==mode;
 el('status').textContent=mode!=='workspace'?'Не подключено':connected?'В сети':'Восстановление связи';
 el('status').dataset.connected=String(mode==='workspace'&&!!connected);
 el('offline').hidden=!!connected;
 if(mode==='workspace')await render();
}
el('retryConnection').onclick=async()=>{
 msg('');
 try{const response=await chrome.runtime.sendMessage({type:'retry-connection'});if(!response?.ok)throw Error();msg('Проверяем соединение…');}
 catch{msg('Фоновая часть виджета не ответила. Перезагрузите расширение на странице расширений браузера.');}
};
el('begin').onclick=()=>{editing=true;msg('');screen().then(()=>el('invite').focus());};
el('back').onclick=()=>{if(busy)return;editing=false;el('invite').value='';el('token').value='';el('address').value='';msg('');screen();};
async function pair(invitation){
 if(busy)return;busy=true;for(const id of ['save','useInvite','back'])el(id).disabled=true;
 try{
  const p=invitation?parseInvite(el('invite').value):{address:el('address').value,code:el('token').value.trim()};
  const g=parseGateway(p.address);if(!/^[a-f0-9]{32}$/.test(p.code))throw Error('Введите одноразовый код из локальной панели');
  if(!await chrome.permissions.request({origins:[g.permission]}))throw Error('Доступ к серверу не разрешён');
  const r=await fetch(g.pair,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({kind:'workstations',code:p.code}),credentials:'omit',redirect:'error',signal:AbortSignal.timeout(8000)});
  if(!r.ok)throw Error('Приглашение недействительно или истекло. Запросите новое у администратора.');
  const data=await r.json();if(typeof data.token!=='string'||!/^[a-f0-9]{64}$/.test(data.token))throw Error('Некорректный ответ шлюза');
  await chrome.storage.local.set({address:g.address,token:data.token});editing=false;el('invite').value='';el('token').value='';el('address').value='';msg('Рабочее место подключено. Ожидаем соединения с сервером.');await screen();
 }catch(e){msg(e instanceof TypeError?'Не удалось связаться с сервером. Проверьте локальную сеть и сертификат.':e.message||'Ошибка подключения');}
 finally{busy=false;for(const id of ['save','useInvite','back'])el(id).disabled=false;}
}
el('useInvite').onclick=()=>pair(true);
el('save').onclick=()=>pair(false);
el('probe').onclick=async()=>{el('probe').disabled=true;try{const g=parseGateway(el('address').value);if(!g.pair.startsWith('https:'))throw Error();if(!await chrome.permissions.request({origins:[g.permission]}))throw Error();await probeGateway(el('address').value);msg('Сервер доступен, HTTPS проверен.');}catch{msg('Не удалось проверить сервер. Проверьте адрес, сеть и сертификат.');}finally{el('probe').disabled=false;}};
el('disconnect').onclick=async()=>{if(!confirm('Отключить рабочее место? Для повторного подключения нужно новое приглашение.'))return;await chrome.storage.local.remove(['address','token','callDisplay']);await chrome.storage.session.remove(['connected','connectionProblem','calls','clientFields']);editing=false;el('calls').replaceChildren();msg('Рабочее место отключено.');await screen();};
el('clear').onclick=async()=>{await chrome.storage.session.remove('calls');const active=await chrome.notifications.getAll();await Promise.all(Object.keys(active).filter(id=>!id.startsWith('chat:')&&!id.startsWith('channel:')).map(id=>chrome.notifications.clear(id)));await chrome.action.setBadgeText({text:''});await render();};
function callField({id,label,value}){
 const isNumber=id==='phone';
 const row=node('div',undefined,'call-field');
 const text=node('div',undefined,isNumber?'number':'field');
 const copyTarget=node('span',value);
 if(!isNumber)text.append(document.createTextNode(label+': '));
 text.append(copyTarget);
 const button=node('button','Копировать');
 button.type='button';
 button.setAttribute('aria-label','Копировать поле «'+label+'»');
 button.onclick=async()=>{
  const status=el('copyStatus');
  status.hidden=false;
  try{
   await navigator.clipboard.writeText(value);
   status.textContent='Скопировано: '+label;
  }catch{
   const range=document.createRange();
   range.selectNodeContents(copyTarget);
   const selection=window.getSelection();
   selection.removeAllRanges();
   selection.addRange(range);
   status.textContent='Текст выделен. Нажмите Ctrl+C.';
  }
 };
 row.append(text,button);
 return row;
}
function retryableChatSender(){
 let pending,sending=false;
 return async payload=>{
  if(sending)throw Error('Дождитесь подтверждения отправки');
  const key=JSON.stringify(payload);
  if(pending?.key!==key)pending={key,id:crypto.randomUUID()};
  sending=true;
  try{
   const result=await chrome.runtime.sendMessage({type:'chat-send',...payload,submissionId:pending.id});
   if(!result?.ok)throw Error(result?.error||'Не удалось отправить сообщение');
   pending=null;
   return result;
  }finally{sending=false;}
 };
}
const sendCardMessage=retryableChatSender();
function shareClientCard(fields,peers){
 const options=fields.map(({label,value})=>({label,value:String(value)})).filter(field=>field.label.length<=80&&field.value.length<=500).slice(0,16);
 if(!options.length||!peers.length)return null;
 const editor=node('details',undefined,'client-share');
 editor.append(node('summary','Передать карточку коллеге'));
 const form=node('form');
 const recipient=node('select');
 recipient.required=true;
 recipient.setAttribute('aria-label','Получатель карточки');
 const placeholder=node('option','Выберите коллегу');placeholder.value='';
 recipient.append(placeholder,...peers.map(peer=>{const option=node('option',peer.name);option.value=peer.id;return option;}));
 const fieldsList=node('fieldset');
 fieldsList.append(node('legend','Поля карточки'));
 options.forEach((field,index)=>{
  const choice=node('input');choice.type='checkbox';choice.value=String(index);choice.checked=true;
  const label=node('label');label.append(choice,node('span',field.label+' · '+field.value));fieldsList.append(label);
 });
 const send=node('button','Отправить карточку');send.type='submit';
 const status=node('p',undefined,'muted');status.setAttribute('role','status');
 form.append(recipient,fieldsList,send,status);
 editor.append(form);
 form.onsubmit=async event=>{
  event.preventDefault();
  const card=[...fieldsList.querySelectorAll('input:checked')].map(choice=>options[Number(choice.value)]);
  if(!card.length||card.reduce((length,field)=>length+field.label.length+field.value.length,0)>2000){status.textContent='Выберите поля карточки общим объёмом до 2000 символов.';return;}
  send.disabled=true;
  try{
   await sendCardMessage({to:recipient.value,text:'Карточка клиента',card});
   status.textContent='Карточка отправлена в личный диалог.';
  }catch(error){status.textContent=error.message;}
  finally{send.disabled=false;}
 };
 return editor;
}

let savingDisplay=Promise.resolve();
function saveDisplay(change){
 savingDisplay=savingDisplay.catch(()=>{}).then(async()=>{
  const {callDisplay={}}=await chrome.storage.local.get('callDisplay');
  await chrome.storage.local.set({callDisplay:change(callDisplay)});
 });
 savingDisplay.catch(()=>{msg('Не удалось сохранить настройки окна.');renderDisplaySettings().catch(()=>{});});
}

el('preferredWindow').onchange=event=>{
 const mode=event.target.value;
 saveDisplay(display=>({...display,mode}));
};

async function renderDisplaySettings(){
 if(callWindow)return;
 const [{clientFields},{callDisplay}]=await Promise.all([
  chrome.storage.session.get('clientFields'),chrome.storage.local.get('callDisplay')
 ]);
 el('preferredWindow').value=callDisplay?.mode==='full'?'full':'mini';
 el('displayFields').replaceChildren(...callFieldOptions(clientFields).map(({id,label})=>{
  const row=node('tr');
  const heading=node('th',label);
  heading.scope='row';
  row.append(heading);
  for(const [mode,description] of [['mini','Компактное окно'],['full','Расширенное окно']]){
   const cell=node('td');
   const checkbox=node('input');
   checkbox.type='checkbox';
   checkbox.checked=fieldVisible(callDisplay,mode,id);
   checkbox.setAttribute('aria-label',description+' — '+label);
   checkbox.onchange=()=>{
    const checked=checkbox.checked;
    saveDisplay(display=>({...display,[mode]:{...display[mode],[id]:checked}}));
   };
   cell.append(checkbox);
   row.append(cell);
  }
  return row;
 }));
}

function bitrixCardLink(call, fields){
 const identity=fields.find(field=>field.id==='bitrix24:id'||field.id==='bitrix24:lead-id');
 if(!identity)return null;
 const {id:fieldId,value:id}=identity;
 const entity=fieldId==='bitrix24:id'?'contact':'lead';
 const card=call.clients?.find(item=>item.fields?.some(field=>field.id===fieldId&&field.value===id));
 if(typeof card?.crmUrl!=='string')return null;
 let url;
 try{url=new URL(card.crmUrl);}catch{return null;}
 if(!url||url.protocol!=='https:'||url.port||url.username||url.password||url.search||url.hash||
    !/^[a-z0-9][a-z0-9-]*\.bitrix24\.(?:ru|com)$/.test(url.hostname)||
    !/^[1-9]\d{0,14}$/.test(id)||url.pathname!=='/crm/'+entity+'/details/'+id+'/')return null;
 const link=node('a','Открыть в Битрикс24');
 link.href=url.href;
 link.target='_blank';
 link.rel='noopener noreferrer';
 return link;
}

const repeatNames={daily:'Каждый день',weekly:'Каждую неделю',monthly:'Каждый месяц'};
const taskFields={
 call:{title:'callTaskTitle',details:'callTaskDetails',due:'callTaskDue',remind:'callTaskRemind',repeat:'callTaskRepeat',to:'callTaskAssignee',steps:'callTaskSteps'},
 chat:{title:'taskTitle',details:'taskDescription',due:'taskDue',remind:'taskRemind',repeat:'taskRepeat',to:'taskAssignee',steps:'taskSteps'}
};
async function workspaceRequest(type,fields){
 const result=await chrome.runtime.sendMessage({type,...fields});
 if(!result?.ok)throw Error(result?.error||'Связь со шлюзом потеряна.');
 return result;
}
function setTaskRepeatAvailable(fields,available){
 const select=el(fields.repeat);
 select.disabled=!available;
 select.hidden=!available;
 select.labels[0].hidden=!available;
 el(fields.due).required=el(fields.remind).checked||(available&&Boolean(select.value));
}
function taskSteps(fields){
 const editor=el(fields.steps+'Editor');
 if(editor.hidden)return [];
 const steps=el(fields.steps).value.split('\n').map(line=>line.trim()).filter(Boolean);
 if(steps.length>12||steps.some(step=>step.length>120))throw Error('До 12 шагов, каждый до 120 символов.');
 return steps;
}
function taskTiming(fields){
 const due=el(fields.due).value,remind=el(fields.remind).checked;
 const repeat=el(fields.repeat),interval=repeat.disabled?'':repeat.value;
 const dueAt=due?new Date(due).getTime():null;
 if((remind||interval)&&(!dueAt||dueAt<=Date.now()))throw Error('Выберите будущую дату и время первого срока.');
 return {due:due.slice(0,10),dueAt,remind,steps:taskSteps(fields),...(interval?{repeat:{interval,start:due,zone:Intl.DateTimeFormat().resolvedOptions().timeZone}}:{})};
}
function dateInput(date){
 return [date.getFullYear(),date.getMonth()+1,date.getDate()].map((value,index)=>String(value).padStart(index?2:4,'0')).join('-');
}
function templateFromTask(fields){
 const due=el(fields.due).value;
 const date=due.slice(0,10);
 const days=date?Math.round((Date.parse(date)-Date.parse(dateInput(new Date())))/86400000):null;
 if(days!==null&&(days<0||days>365))throw Error('Срок шаблона должен быть в пределах 365 дней.');
 const title=el(fields.title).value.trim(),details=el(fields.details).value.trim();
 return {
  kind:'task',
  text:fields===taskFields.call&&title===callForm.dataset.suggested?'Перезвонить клиенту':title,
  description:fields===taskFields.call&&details===callForm.dataset.phoneLine?'':details,
  delay:days,clock:due.slice(11,16),remind:Boolean(due)&&el(fields.remind).checked,
  interval:due?el(fields.repeat).value:'',to:el(fields.to).value,steps:taskSteps(fields)
 };
}
function useTaskTemplate(template,fields){
 el(fields.title).value=template.text;
 const phone=fields===taskFields.call?callForm.dataset.phoneLine:'';
 el(fields.details).value=[template.description,phone].filter(Boolean).join('\n').slice(0,1200);
 const start=new Date();
 if(template.delay!==null)start.setDate(start.getDate()+template.delay);
 let due=template.clock?dateInput(start)+'T'+template.clock:'';
 if(due&&template.delay===0&&new Date(due).getTime()<=Date.now()){
  start.setDate(start.getDate()+1);
  due=dateInput(start)+'T'+template.clock;
 }
 el(fields.due).value=due;
 el(fields.repeat).value=template.interval??'';
 const assignee=el(fields.to);
 if(template.to&&[...assignee.options].some(option=>option.value===template.to))assignee.value=template.to;
 el(fields.remind).checked=template.remind;
 el(fields.due).required=template.remind||Boolean(el(fields.repeat).value);
 el(fields.steps).value=(template.steps??[]).join('\n');
 el(fields.steps+'Editor').open=Boolean(template.steps?.length);
 el(fields.title).focus();
}
function renderTemplates(id,templates,kind,apply,status){
 const list=el(id);
 list.replaceChildren(...(templates??[]).filter(item=>item.kind===kind).map(item=>{
  const label=item.text.length>44?item.text.slice(0,41)+'…':item.text;
  const row=node('span',undefined,'template-item');
  const use=node('button',label);
  use.type='button';
  use.title=item.text;
  use.onclick=()=>apply(item);
  const remove=node('button','×');
  remove.type='button';
  remove.setAttribute('aria-label','Удалить шаблон '+label);
  remove.onclick=async()=>{
   if(!window.confirm('Удалить шаблон «'+label+'»?'))return;
   try{await workspaceRequest('chat-template-change',{id:item.id,remove:true});}
   catch(error){status(error.message);}
  };
  row.append(use,remove);
  return row;
 }));
}
function taskStatus(text){el('chatTaskStatus').textContent=text;}
function outcomeStatus(text){el('callOutcomeStatus').textContent=text;}
for(const [id,fields,status] of [
 ['saveTaskTemplate',taskFields.chat,taskStatus],['saveCallTaskTemplate',taskFields.call,text=>callStatus(text)]
]){
 el(id).onclick=async()=>{
  try{
   const draft=templateFromTask(fields);
   if(!draft.text)throw Error('Введите название шаблона.');
   await workspaceRequest('chat-template-change',draft);
   status('Шаблон сохранён.');
  }catch(error){status(error.message);}
 };
}
for(const fields of Object.values(taskFields)){
 const required=()=>{el(fields.due).required=el(fields.remind).checked||Boolean(el(fields.repeat).value);};
 el(fields.remind).onchange=required;
 el(fields.repeat).onchange=required;
}

const callForm=el('callTaskForm');
const outcomeForm=el('callOutcomeForm');
const outcomeText=el('callOutcomeText');
let outcomeDraft;
let outcomeRequest=0;
let callTaskAttempt;
let callTaskScope;
let callRenderRevision=0;
function callStatus(text){
 const element=el('callActionStatus');
 element.textContent=text;
 element.hidden=!text;
}

async function openCallTask(call,card){
 const {chatSelf,chatPeers=[],chatScope,chatTasks}=await chrome.storage.session.get(['chatSelf','chatPeers','chatScope','chatTasks']);
 if(!chatSelf||!chatScope||!Array.isArray(chatTasks)||!card.isConnected)return;
 if(!callForm.hidden&&callForm.dataset.call===call.id){el('callTaskTitle').focus();return;}
 if(!callForm.hidden&&callForm.dataset.call!==call.id&&!window.confirm('Заменить текущее поручение новым?'))return;
 callForm.reset();
 el('callTaskStepsEditor').open=false;
 el('callTaskDue').required=false;
 callTaskAttempt=null;
 callTaskScope=chatScope;
 callForm.dataset.call=call.id;
 const assignee=el('callTaskAssignee');
 assignee.replaceChildren(...[{id:chatSelf,name:'Себе'},...chatPeers.filter(peer=>!peer.group)].map(peer=>{
  const option=node('option',peer.name);
  option.value=peer.id;
  return option;
 }));
 const label=String(call.name||call.phone||'клиенту');
 callForm.dataset.suggested=('Перезвонить: '+label).slice(0,120);
 callForm.dataset.phoneLine=call.phone?'Телефон: '+call.phone:'';
 el('callTaskTitle').value=callForm.dataset.suggested;
 el('callTaskDetails').value=call.phone!==label?callForm.dataset.phoneLine:'';
 card.after(callForm);
 callForm.hidden=false;
 el('callTaskTitle').focus();
}

el('cancelCallTask').onclick=()=>{callForm.hidden=true;callTaskAttempt=null;};
callForm.onsubmit=async event=>{
 event.preventDefault();
 const button=callForm.querySelector('button[type=submit]');
 if(button.disabled)return;
 let timing;
 try{timing=taskTiming(taskFields.call);}catch(error){callStatus(error.message);return;}
 const payload={type:'chat-task-create',to:el('callTaskAssignee').value,title:el('callTaskTitle').value.trim(),description:el('callTaskDetails').value.trim(),...timing};
 const key=JSON.stringify(payload);
 if(callTaskAttempt?.key!==key)callTaskAttempt={key,id:crypto.randomUUID()};
 const attempt=callTaskAttempt;
 button.disabled=true;
 try{
  const result=await chrome.runtime.sendMessage({...payload,submissionId:attempt.id});
  if(callTaskAttempt!==attempt)return;
  if(!result?.ok)throw Error(result?.error||'Не удалось создать поручение');
  callForm.hidden=true;
  callTaskAttempt=null;
  callStatus('Поручение сохранено.');
 }catch(error){if(callTaskAttempt===attempt)callStatus(error.message);}
 finally{button.disabled=false;}
};

async function openOutcome(call,card,scope,callback=false){
 if(outcomeDraft?.id===call.id&&!outcomeForm.hidden){el('quickCallback').hidden=!callback;(callback?el('callbackHour'):outcomeText).focus();return;}
 if(!outcomeForm.hidden&&outcomeDraft&&outcomeText.value!==outcomeDraft.saved&&!window.confirm('Заменить несохранённый итог?'))return;
 const request=++outcomeRequest;
 const fields={id:call.id,phone:call.phone};
 const result=await workspaceRequest('call-outcome-read',fields);
 const currentScope=(await chrome.storage.session.get('chatScope')).chatScope;
 if(request!==outcomeRequest||scope!==currentScope||!card.isConnected)return;
 const {current,previous}=result.outcome;
 outcomeDraft={...fields,title:('Перезвонить: '+(call.name||call.phone||'клиенту')).slice(0,120),scope,revision:current?.revision??0,saved:current?.text??''};
 el('callbackDue').value='';
 el('quickCallback').hidden=!callback;
 outcomeText.value=outcomeDraft.saved;
 const prior=el('previousCallOutcome');
 prior.hidden=!previous;
 prior.textContent=previous?'Прошлый итог · '+new Date(previous.updatedAt).toLocaleDateString('ru-RU')+' · '+previous.text:'';
 outcomeStatus('');
 outcomeForm.dataset.call=call.id;
 card.after(outcomeForm);
 outcomeForm.hidden=false;
 (callback?el('callbackHour'):outcomeText).focus();
}
el('closeCallOutcome').onclick=()=>{
 if(outcomeDraft&&outcomeText.value!==outcomeDraft.saved&&!window.confirm('Закрыть итог без сохранения?'))return;
 outcomeRequest++;
 outcomeForm.hidden=true;
 outcomeDraft=null;
};
outcomeForm.onsubmit=async event=>{
 event.preventDefault();
 const draft=outcomeDraft;
 const button=outcomeForm.querySelector('button[type=submit]');
 if(!draft||button.disabled)return;
 button.disabled=true;
 try{
  const {outcome}=await workspaceRequest('call-outcome-save',{id:draft.id,phone:draft.phone,text:outcomeText.value,revision:draft.revision});
  if(outcomeDraft!==draft)return;
  outcomeDraft={...draft,revision:outcome.current.revision,saved:outcome.current.text};
  outcomeText.value=outcomeDraft.saved;
  outcomeStatus('Итог сохранён.');
 }catch(error){if(outcomeDraft===draft)outcomeStatus(error.message);}
 finally{button.disabled=false;}
};
async function scheduleCallback(option){
 const draft=outcomeDraft;
 const buttons=[...outcomeForm.querySelectorAll('button')];
 if(!draft||buttons.some(button=>button.disabled))return;
 const text=outcomeText.value.trim()||'Клиент попросил перезвонить.';
 const selected=el('callbackDue').value;
 const key=JSON.stringify([option,text,option==='custom'?selected:'']);
 if(draft.callback?.key!==key){
  const date=new Date(option==='custom'?selected:Date.now());
  if(option==='hour')date.setTime(date.getTime()+3600000);
  if(option==='tomorrow'){
   date.setDate(date.getDate()+1);
   date.setHours(10,0,0,0);
  }
  if(!Number.isFinite(date.getTime())||date.getTime()<=Date.now()){outcomeStatus('Выберите будущую дату и время.');return;}
  draft.callback={key,fields:{id:draft.id,phone:draft.phone,title:draft.title,revision:draft.revision,text,
   due:dateInput(date),dueAt:date.getTime(),submissionId:crypto.randomUUID()}};
 }
 for(const button of buttons)button.disabled=true;
 try{
  const {outcome}=await workspaceRequest('call-schedule-callback',draft.callback.fields);
  if(outcomeDraft!==draft)return;
  outcomeDraft={...draft,callback:null,revision:outcome.current.revision,saved:outcome.current.text};
  outcomeText.value=outcomeDraft.saved;
  el('quickCallback').hidden=true;
  const time=new Date(draft.callback.fields.dueAt).toLocaleString('ru-RU',{dateStyle:'medium',timeStyle:'short'});
  outcomeStatus('Итог сохранён. Напоминание о звонке — '+time+'.');
 }catch(error){if(outcomeDraft===draft)outcomeStatus(error.message);}
 finally{for(const button of buttons)button.disabled=false;}
}
for(const [id,option] of [['callbackHour','hour'],['callbackTomorrow','tomorrow'],['callbackCustom','custom']]){
 el(id).onclick=()=>scheduleCallback(option);
}
el('saveOutcomeTemplate').onclick=async()=>{
 try{
  const text=outcomeText.value.trim();
  if(!text)throw Error('Введите текст шаблона.');
  await workspaceRequest('chat-template-change',{kind:'outcome',text});
  outcomeStatus('Шаблон сохранён.');
 }catch(error){outcomeStatus(error.message);}
};
function insertOutcomeTemplate(item){
 const start=outcomeText.selectionStart,end=outcomeText.selectionEnd;
 const separator=start&&outcomeText.value[start-1]!=='\n'?'\n':'';
 const suffix=end<outcomeText.value.length&&outcomeText.value[end]!=='\n'?'\n':'';
 const insert=separator+item.text+suffix;
 if(outcomeText.value.length-end+start+insert.length>1200){outcomeStatus('Итог может содержать до 1200 символов.');return;}
 outcomeText.setRangeText(insert,start,end,'end');
 outcomeText.focus();
}

function callControls(call,state){
 const row=node('div',undefined,'call-control');
 const actions=state?.state==='ringing'?[['answer','Принять вызов'],['reject','Отклонить']]:
  state?.state==='active'?[['hangup','Завершить звонок']]:[];
 for(const [action,label] of actions){
  const button=node('button',label,action==='answer'?'primary':'end-call');
  button.type='button';
  button.disabled=Boolean(state.pending);
  button.onclick=async()=>{
   for(const item of row.querySelectorAll('button'))item.disabled=true;
   callStatus('');
   try{
    const result=await chrome.runtime.sendMessage({type:'call-command',id:call.id,action});
    if(!result?.ok)throw Error(result?.error||'Не удалось передать действие');
   }catch(error){callStatus(error.message);await render().catch(()=>{});}
  };
  row.append(button);
 }
 return row;
}

async function render(){
 const revision=++callRenderRevision;
 const [{calls=[],chatCards,chatPeers=[],chatTasks,chatScope,chatTemplates,chatWorkflows,callStates=[]},{callDisplay}]=await Promise.all([
  chrome.storage.session.get(['calls','chatCards','chatPeers','chatTasks','chatScope','chatTemplates','chatWorkflows','callStates']),chrome.storage.local.get('callDisplay')
 ]);
 if(revision!==callRenderRevision)return;
 if(!callForm.hidden&&callTaskScope!==chatScope){callForm.hidden=true;callForm.reset();callTaskAttempt=null;}
 if(outcomeDraft&&outcomeDraft.scope!==chatScope){
  outcomeForm.hidden=true;
  outcomeText.value='';
  outcomeDraft=null;
  outcomeRequest++;
 }
 const formFocused=[callForm,outcomeForm].some(form=>form.contains(document.activeElement))?document.activeElement:null;
 const container=el('calls'),states=new Map(callStates.map(state=>[state.id,state]));
 for(const form of [callForm,outcomeForm])if(container.contains(form))container.after(form);
 el('saveCallTaskTemplate').hidden=!Array.isArray(chatTemplates);
 el('callTaskStepsEditor').hidden=!chatWorkflows;
 if(!chatWorkflows)el('quickCallback').hidden=true;
 setTaskRepeatAvailable(taskFields.call,Array.isArray(chatTemplates));
 renderTemplates('callTaskTemplates',chatTemplates,'task',item=>useTaskTemplate(item,taskFields.call),callStatus);
 renderTemplates('callOutcomeTemplates',chatTemplates,'outcome',insertOutcomeTemplate,outcomeStatus);
 el('empty').hidden=calls.length>0;
 const visibleCalls=windowMode==='mini'?calls.slice(0,1):calls;
 el('calls').replaceChildren(...visibleCalls.map(call=>{
  const card=node('article');
  card.dataset.call=call.id;
  if(windowMode==='full'){
   const head=node('div',undefined,'callhead');
   head.append(node('span',call.source||'Телефон'),node('time',new Date(call.time).toLocaleTimeString()));
   card.append(head);
  }
  const fields=displayedCallFields(call,callDisplay,windowMode);
  if(!call.phone&&fieldVisible(callDisplay,windowMode,'phone'))card.append(node('div','Номер скрыт','number'));
  card.append(...fields.basic.map(callField));
  for(const client of fields.clients){
   const details=node('div',undefined,'client');
   details.append(...client.map(callField));
   const link=bitrixCardLink(call,client);
   if(link)details.append(link);
   if(chatCards&&windowMode==='full'){
    const phone=fields.basic.find(field=>field.id==='phone');
    const share=shareClientCard(phone?[phone,...client]:client,chatPeers.filter(peer=>!peer.group));
    if(share)details.append(share);
   }
   card.append(details);
  }
  if(!fields.basic.length&&!fields.clients.length&&(call.phone||!fieldVisible(callDisplay,windowMode,'phone')))card.append(node('div','Нет данных для выбранных полей','muted'));
  else if(windowMode==='full'&&!call.clients?.length)card.append(node('div','В локальной базе не найден','muted'));
  const actions=callControls(call,states.get(call.id));
  if(Array.isArray(chatTasks)&&!call.id.startsWith('test:')){
   const task=node('button','Создать поручение');
   task.type='button';
   task.onclick=()=>openCallTask(call,card).catch(()=>callStatus('Не удалось открыть поручение.'));
   actions.append(task);
  }
  if(Array.isArray(chatTemplates)&&!call.id.startsWith('test:')){
   const outcome=node('button','Итог разговора');
   outcome.type='button';
   outcome.onclick=()=>openOutcome(call,card,chatScope).catch(error=>callStatus(error.message));
   actions.append(outcome);
   if(chatWorkflows&&call.phone){
    const callback=node('button','Перезвонить');
    callback.type='button';
    callback.onclick=()=>openOutcome(call,card,chatScope,true).catch(error=>callStatus(error.message));
    actions.append(callback);
   }
  }
  if(actions.childElementCount)card.append(actions);
  return card;
 }));
 for(const form of [callForm,outcomeForm]){
  if(form.hidden)continue;
  const anchor=[...container.children].find(card=>card.tagName==='ARTICLE'&&card.dataset.call===form.dataset.call);
  if(anchor)anchor.after(form);
 }
 if(formFocused?.isConnected)formFocused.focus({preventScroll:true});
}

let fileBusy=false,pendingUpload=null;
el('chatFile').addEventListener('change',()=>{pendingUpload=null;});
const textDrafts=new Map();
let composerPeer='',preferredPeer='',composerScope;
function selectComposer(peer,scope){
 const changedScope=scope!==composerScope;
 if(!changedScope&&peer===composerPeer)return;
 const input=el('chatText');
 const previous=textDrafts.get(composerPeer);
 if(changedScope){
  textDrafts.clear();
  preferredPeer='';
 }else if(previous)previous.text=input.value;
 composerScope=scope;
 composerPeer=peer;
 if(peer){
  preferredPeer=peer;
  if(!textDrafts.has(peer))textDrafts.set(peer,{text:'',status:'',send:retryableChatSender()});
 }
 input.value=textDrafts.get(peer)?.text??'';
 el('chatFile').value='';
 el('fileStatus').textContent='';
 pendingUpload=null;
}
async function attachmentRequest(path,scope,options={}){
 const {address,token}=await chrome.storage.local.get(['address','token']);
 const {connected,chatScope}=await chrome.storage.session.get(['connected','chatScope']);
 if(!connected||!token||!address)throw Error('Шлюз не подключён');
 if(chatScope!==scope)throw Error('Установка шлюза изменилась');
 const g=parseGateway(address);
 if(!g.pair.startsWith('https:'))throw Error('Для файлов требуется HTTPS');
 const result=await fetch(new URL(path,g.pair),{...options,headers:{...options.headers,Authorization:'Bearer '+token},credentials:'omit',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(120000)});
 if(!result.ok)throw Error('Файл недоступен или превышен лимит хранения');
 const current=await chrome.storage.local.get(['address','token']);
 if(current.address!==address||current.token!==token)throw Error('Рабочее место изменилось');
 if((await chrome.storage.session.get('chatScope')).chatScope!==scope)throw Error('Установка шлюза изменилась');
 return result;
}
async function downloadAttachment(attachment){
 const status=el('fileStatus');
 const scope=composerScope;
 try{
  if(!/^[a-f0-9-]{36}$/.test(attachment.id))throw Error('Некорректное вложение');
  status.textContent='Скачиваем…';
  const response=await attachmentRequest('/chat-files/'+attachment.id,scope);
  const blob=await response.blob();
  if(composerScope!==scope)throw Error('Установка шлюза изменилась');
  if(blob.size!==attachment.size||blob.size>20*1024*1024)throw Error('Размер файла не совпадает');
  const url=URL.createObjectURL(blob);
  const link=node('a');link.href=url;link.download=attachment.name;link.click();
  setTimeout(()=>URL.revokeObjectURL(url),60000);
  status.textContent='Файл передан браузеру для сохранения';
 }catch(error){status.textContent=error.message||'Ошибка скачивания';}
}
el('sendChatFile').onclick=async()=>{
 if(fileBusy)return;
 const file=el('chatFile').files[0],to=el('chatPeer').value,status=el('fileStatus');
 if(to!==composerPeer)return;
 if(!to||!file){status.textContent='Выберите коллегу и файл';return;}
 if(!file.size||file.size>20*1024*1024){status.textContent='Размер файла должен быть от 1 байта до 20 МБ';return;}
 if(!pendingUpload||pendingUpload.file!==file||pendingUpload.to!==to)pendingUpload={file,to,id:crypto.randomUUID()};
 const attempt=pendingUpload;
 fileBusy=true;el('sendChatFile').disabled=true;status.textContent='Передаём файл…';
 try{
  await attachmentRequest('/chat-files',composerScope,{method:'POST',headers:{'Content-Type':'application/octet-stream','X-File-Name':encodeURIComponent(file.name),'X-Chat-To':encodeURIComponent(to),'X-Upload-Id':attempt.id},body:file});
  if(pendingUpload===attempt){pendingUpload=null;el('chatFile').value='';status.textContent='Файл сохранён на локальном шлюзе';}
 }catch(error){if(pendingUpload===attempt)status.textContent=error.message||'Ошибка передачи';}
 finally{fileBusy=false;el('sendChatFile').disabled=!el('chatPeer').value;}
};
let dialog=null;
let renderedDialog=null;
let visibleChatIds=[];
let groupEditor=null;
let requestedGroup;
let pendingTask=null;
let taskScope;
const taskStatusNames=new Map([['open','Назначено'],['doing','В работе'],['done','Выполнено']]);
function showTasks(tasks,self,peers,scope,ready,templates,workflows){
 const toggle=el('toggleTasks'),panel=el('chatTaskPanel');
 const available=Array.isArray(tasks);
 const submit=el('chatTaskForm').querySelector('[type=submit]');
 const statusMessage=el('chatTaskStatus');
 const reconnect='Повторное подключение к шлюзу…';
 if(taskScope!==scope||ready&&!available){
  taskScope=scope;
  panel.hidden=true;
  toggle.setAttribute('aria-expanded','false');
  el('chatTaskForm').reset();
  el('taskDue').required=false;
  el('tasksToday').checked=false;
  el('taskComposer').open=false;
  pendingTask=null;
  statusMessage.textContent='';
 }
 toggle.hidden=!available&&panel.hidden;
 submit.disabled=!available||Boolean(pendingTask?.saving);
 if(!available){
  el('chatTaskList').replaceChildren();
  if(!panel.hidden&&!statusMessage.textContent)statusMessage.textContent=reconnect;
  return;
 }
 if(statusMessage.textContent===reconnect)statusMessage.textContent='';
 const assigned=tasks.filter(task=>task.to===self&&task.status!=='done').length;
 toggle.textContent=assigned?'Поручения ('+assigned+')':'Поручения';
 if(panel.hidden)return;
 const colleagues=[{id:self,name:'Себе'},...peers.filter(peer=>!peer.group)];
 const assignee=el('taskAssignee'),previous=assignee.value;
 const placeholder=node('option','Выберите исполнителя');placeholder.value='';
 assignee.replaceChildren(placeholder,...colleagues.map(peer=>{const option=node('option',peer.name);option.value=peer.id;return option;}));
 assignee.value=colleagues.some(peer=>peer.id===previous)?previous:self;
 el('taskComposer').hidden=!colleagues.length;
 el('saveTaskTemplate').hidden=!Array.isArray(templates);
 el('taskStepsEditor').hidden=!workflows;
 setTaskRepeatAvailable(taskFields.chat,Array.isArray(templates));
 renderTemplates('taskTemplates',templates,'task',item=>useTaskTemplate(item,taskFields.chat),taskStatus);
 const currentDate=dateInput(new Date());
 const showToday=el('tasksToday').checked;
 const results=tasks.filter(task=>!showToday||task.to===self&&task.status!=='done'&&task.due&&task.due<=currentDate)
  .sort((a,b)=>Number(a.status==='done')-Number(b.status==='done')||(a.due||'9999').localeCompare(b.due||'9999')||b.updatedAt-a.updatedAt);
 const latest=new Map();
 for(const task of tasks)if(task.seriesId&&(latest.get(task.seriesId)?.dueAt??-1)<task.dueAt)latest.set(task.seriesId,task);
 const list=el('chatTaskList');
 list.replaceChildren(...results.map(task=>{
  const item=node('article',undefined,'chat-task');
  item.append(node('strong',task.title));
  if(task.repeat)item.append(node('span',task.repeatActive===false?'Повтор остановлен':repeatNames[task.repeat]??'Повторяется','task-label task-repeat'));
  if(task.status!=='done'&&(task.dueAt?task.dueAt<Date.now():task.due&&task.due<currentDate)){
   item.append(node('span','Просрочено','task-label task-overdue'));
  }
  if(task.repeatActive&&task.from===self&&latest.get(task.seriesId)===task){
   const stop=node('button','Остановить повтор');
   stop.type='button';
   stop.onclick=async()=>{
    if(!window.confirm('Остановить будущие повторы? Созданные поручения останутся в списке.'))return;
    stop.disabled=true;
    try{await workspaceRequest('chat-task-stop-repeat',{id:task.seriesId});taskStatus('Повтор остановлен.');}
    catch(error){stop.disabled=false;taskStatus(error.message);}
   };
   item.append(stop);
  }
  const received=task.to===self;
  const counterpart=colleagues.find(peer=>peer.id===(received?task.from:task.to))?.name||'Рабочее место отключено';
  if(task.from!==task.to)item.append(node('small',(received?'Назначил ':'Исполнитель ')+counterpart));
  if(task.description)item.append(node('p',task.description));
  if(Number.isSafeInteger(task.dueAt)){
   const date=new Date(task.dueAt);
   item.append(node('small','Срок '+date.toLocaleString('ru-RU',{dateStyle:'medium',timeStyle:'short'})+(task.remind?' · Напоминание включено':'')));
  }else if(task.due){
   const date=new Date(task.due+'T12:00:00');
   item.append(node('small','Срок '+date.toLocaleDateString('ru-RU')));
  }
  if(task.checklist?.length){
   const steps=node('fieldset',undefined,'task-checklist');
   const done=task.checklist.filter(step=>step.done).length;
   steps.append(node('legend','Чек-лист · '+done+' из '+task.checklist.length));
   for(const [index,step] of task.checklist.entries()){
    const label=node('label');
    const box=node('input');
    box.type='checkbox';
    box.checked=step.done;
    box.disabled=!received||!workflows;
    box.onchange=async()=>{
     steps.disabled=true;
     try{await workspaceRequest('chat-task-update',{id:task.id,revision:task.revision,step:index,checked:box.checked});}
     catch(error){box.checked=step.done;if(taskScope===scope)taskStatus(error.message);}
     finally{steps.disabled=false;}
    };
    label.append(box,document.createTextNode(step.text));
    steps.append(label);
   }
   item.append(steps);
  }
  if(!received)item.append(node('p',taskStatusNames.get(task.status)));
  else {
   const status=node('select');
   status.setAttribute('aria-label','Статус поручения '+task.title);
   status.append(...Array.from(taskStatusNames,([value,label])=>{const option=node('option',label);option.value=value;return option;}));
   status.value=task.status;
   status.onchange=async()=>{
    status.disabled=true;
    try{
     const result=await chrome.runtime.sendMessage({type:'chat-task-update',id:task.id,status:status.value,revision:task.revision});
     if(!result?.ok)throw Error(result?.error||'Не удалось обновить поручение');
     if(taskScope===scope)el('chatTaskStatus').textContent='';
    }catch(error){status.value=task.status;if(taskScope===scope)el('chatTaskStatus').textContent=error.message;}
    finally{status.disabled=false;}
   };
   item.append(status);
  }
  return item;
 }));
 if(!results.length)list.append(node('p',showToday?'На сегодня и просроченных поручений нет.':'Поручений пока нет.','muted'));
}
el('toggleTasks').onclick=()=>{
 const panel=el('chatTaskPanel');
 panel.hidden=!panel.hidden;
 el('toggleTasks').setAttribute('aria-expanded',String(!panel.hidden));
 renderChat().catch(()=>{});
};
el('tasksToday').onchange=()=>renderChat().catch(()=>{});
el('chatTaskForm').onsubmit=async event=>{
 event.preventDefault();
 const form=el('chatTaskForm'),button=form.querySelector('button[type=submit]');
 if(button.disabled)return;
 let timing;
 try{timing=taskTiming(taskFields.chat);}catch(error){taskStatus(error.message);return;}
 const payload={to:el('taskAssignee').value,title:el('taskTitle').value.trim(),description:el('taskDescription').value.trim(),...timing};
 if(!payload.to||!payload.title)return;
 const key=JSON.stringify(payload);
 if(pendingTask?.key!==key)pendingTask={key,id:crypto.randomUUID()};
 const attempt=pendingTask;
 attempt.saving=true;
 button.disabled=true;
 try{
  const result=await chrome.runtime.sendMessage({type:'chat-task-create',...payload,submissionId:attempt.id});
  if(pendingTask!==attempt)return;
  if(!result?.ok)throw Error(result?.error||'Не удалось назначить поручение');
  pendingTask=null;
  form.reset();
  el('taskStepsEditor').open=false;
  el('taskDue').required=false;
  el('taskComposer').open=false;
  el('chatTaskStatus').textContent='Поручение назначено.';
 }catch(error){if(pendingTask===attempt)el('chatTaskStatus').textContent=error.message;}
 finally{
  attempt.saving=false;
  await renderChat().catch(()=>{});
 }
};
function closeGroupEditor(){
 groupEditor=null;
 el('chatGroupForm').hidden=true;
 el('chatGroupName').value='';
 el('chatGroupMembers').replaceChildren(node('legend','Участники'));
 el('chatGroupStatus').textContent='';
}
async function openGroupEditor(id){
 const {chatPeers=[],chatGroups,chatScope,connected}=await chrome.storage.session.get(['chatPeers','chatGroups','chatScope','connected']);
 if(!chatGroups||!connected)return;
 const group=chatPeers.find(peer=>peer.id===id&&peer.editable);
 if(id&&!group)return;
 closeGroupEditor();
 groupEditor={id,scope:chatScope};
 el('chatGroupForm').querySelector('[type=submit]').disabled=false;
 el('chatGroupName').value=group?.name??'';
 const selected=new Set(group?.members??[]);
 for(const peer of chatPeers.filter(peer=>!peer.group)){
  const label=node('label');
  const input=node('input');input.type='checkbox';input.value=peer.id;input.checked=selected.has(peer.id);
  label.append(input,node('span',peer.name));
  el('chatGroupMembers').append(label);
 }
 el('chatGroupForm').hidden=false;
 el('chatGroupName').focus();
}
el('newChatGroup').onclick=()=>openGroupEditor().catch(()=>{});
el('editChatGroup').onclick=()=>openGroupEditor(el('chatPeer').value).catch(()=>{});
el('cancelChatGroup').onclick=closeGroupEditor;
el('chatGroupForm').onsubmit=async event=>{
 event.preventDefault();
 const editor=groupEditor;
 if(!editor||editor.saving)return;
 const name=el('chatGroupName').value.trim();
 const members=[...el('chatGroupMembers').querySelectorAll('input:checked')].map(input=>input.value);
 const button=el('chatGroupForm').querySelector('[type=submit]');
 if(!name||!members.length||members.length>24){el('chatGroupStatus').textContent='Укажите название и выберите от 1 до 24 коллег.';return;}
 if(editor.id===undefined){
  const key=JSON.stringify([name,members]);
  if(editor.submission?.key!==key)editor.submission={key,id:crypto.randomUUID()};
 }
 editor.saving=true;
 button.disabled=true;
 try{
  const result=await chrome.runtime.sendMessage({type:'chat-group-save',id:editor.id,name,members,submissionId:editor.submission?.id});
  if(editor!==groupEditor)return;
  if(!result?.ok)throw Error(result?.error||'Не удалось сохранить группу');
  requestedGroup=result.id;
  closeGroupEditor();
  await renderChat();
 }catch(error){if(editor===groupEditor)el('chatGroupStatus').textContent=error.message;}
 finally{
  editor.saving=false;
  if(editor===groupEditor)await renderChat().catch(()=>{});
 }
};
function markVisibleChat(){
 if(!dialog||dialog!==renderedDialog||!document.hasFocus()||document.visibilityState!=='visible')return;
 const bounds=el('chatMessages').getBoundingClientRect();
 const top=Math.max(0,bounds.top);
 const bottom=Math.min(window.innerHeight,bounds.bottom);
 if(top>=bottom)return;
 const ids=visibleChatIds.filter(({item})=>{
  const row=item.getBoundingClientRect();
  return row.bottom>top&&row.top<bottom;
 }).map(({id})=>id);
 if(ids.length)chrome.runtime.sendMessage({type:'chat-read',peer:dialog.peer,revision:dialog.revision,ids:ids.slice(0,100)}).catch(()=>{});
}
async function loadDialog(target){
 if(target.loading||target.loaded&&target.before===null)return;
 target.loading=true;
 target.error='';
 el('olderMessages').disabled=true;
 try{
  const result=await chrome.runtime.sendMessage({type:'chat-page',peer:target.peer,revision:target.revision,before:target.before??undefined});
  if(dialog!==target)return;
  if(!result?.ok)throw Error(result?.error||'Не удалось загрузить переписку');
  target.prepended=target.loaded&&result.messages.length>0;
  target.initialPage=!target.loaded;
  target.loaded=true;
  target.before=result.before;
  target.messages=[...result.messages,...target.messages];
 }catch(error){target.error=error.message||'Не удалось загрузить переписку';}
 finally{
  target.loading=false;
  if(dialog===target)await renderChat();
 }
}
let noteScope,noteRevision,noteSaved='',noteBusy=false,lastPanelRequest;
const noteText=el('personalNoteText'),noteStatus=el('personalNoteStatus');
function openChatPanel(panel){
 const button=el(panel==='notes'?'toggleNotes':'toggleTasks');
 const section=el(panel==='notes'?'personalNotes':'chatTaskPanel');
 section.hidden=false;
 button.setAttribute('aria-expanded','true');
}
function showNote(note,scope){
 if(scope!==noteScope){
  noteScope=scope;
  noteSaved='';
  noteText.value='';
  noteStatus.textContent='';
  noteRevision=undefined;
  el('personalNotes').hidden=true;
  el('toggleNotes').setAttribute('aria-expanded','false');
 }
 el('toggleNotes').hidden=!note&&el('personalNotes').hidden;
 el('personalNoteForm').querySelector('button').disabled=!note||noteBusy;
 if(!note||note.revision===noteRevision)return;
 if(noteRevision===undefined||noteText.value===noteSaved){
  noteText.value=note.text;
  noteSaved=note.text;
  noteRevision=note.revision;
 }else if(!noteBusy){
  noteStatus.textContent='Блокнот был обновлён в другом окне. Скопируйте свой черновик и заново откройте окно.';
 }
}
el('toggleNotes').onclick=()=>{
 const panel=el('personalNotes');
 panel.hidden=!panel.hidden;
 el('toggleNotes').setAttribute('aria-expanded',String(!panel.hidden));
 if(!panel.hidden)noteText.focus();
};
el('personalNoteForm').onsubmit=async event=>{
 event.preventDefault();
 if(noteBusy||noteRevision===undefined)return;
 const scope=noteScope,text=noteText.value;
 const button=el('personalNoteForm').querySelector('button');
 noteBusy=true;
 button.disabled=true;
 try{
  const result=await chrome.runtime.sendMessage({type:'chat-note-save',text,revision:noteRevision});
  if(scope!==noteScope)return;
  if(!result?.ok)throw Error(result?.error||'Не удалось сохранить заметку');
  noteRevision=result.note.revision;
  noteSaved=result.note.text;
  noteStatus.textContent='Сохранено.';
 }catch(error){if(scope===noteScope)noteStatus.textContent=error.message;}
 finally{noteBusy=false;renderChat().catch(()=>{});}
};
for(const [id,panel] of [['openTasksWindow','tasks'],['openNotesWindow','notes']]){
 el(id).onclick=()=>chrome.runtime.sendMessage({type:'open-chat-window',panel}).catch(()=>{});
}
async function renderChat(){
 if(callWindow)return;
 const {chatMessages=[],chatPeers=[],chatSelf,chatScope,chatError,chatUnread=[],chatRevision,chatPaging,chatGroups,chatTasks,chatNote,chatTemplates,chatWorkflows,chatPanelRequest,connected}=await chrome.storage.session.get(['chatMessages','chatPeers','chatSelf','chatScope','chatError','chatUnread','chatRevision','chatPaging','chatGroups','chatTasks','chatNote','chatTemplates','chatWorkflows','chatPanelRequest','connected']);
 el('chatUnreadCount').textContent=chatUnread.length?String(chatUnread.length):'';
 el('openTasksWindow').hidden=!Array.isArray(chatTasks);
 el('openNotesWindow').hidden=!chatNote;
 if(!chatWindow)return;
 showNote(chatNote,chatScope);
 showTasks(chatTasks,chatSelf,chatPeers,chatScope,Boolean(chatRevision),chatTemplates,chatWorkflows);
 if(chatPanelRequest&&lastPanelRequest!==chatPanelRequest.id&&chatRevision){
  lastPanelRequest=chatPanelRequest.id;
  openChatPanel(chatPanelRequest.panel);
  if(chatPanelRequest.panel==='tasks')showTasks(chatTasks,chatSelf,chatPeers,chatScope,Boolean(chatRevision),chatTemplates,chatWorkflows);
 }
 const unreadCounts=new Map();
 for(const {from} of chatUnread)unreadCounts.set(from,(unreadCounts.get(from)??0)+1);
 const select=el('chatPeer'),previous=chatScope===composerScope?(select.value||preferredPeer):'';
 select.replaceChildren(...chatPeers.map(peer=>{
  const count=unreadCounts.get(peer.id);
  const option=node('option',peer.name+(count?' ('+count+')':''));option.value=peer.id;return option;
 }));
 if(chatPeers.some(peer=>peer.id===previous))select.value=previous;
 if(requestedGroup&&chatPeers.some(peer=>peer.id===requestedGroup)){select.value=requestedGroup;requestedGroup=undefined;}
 const peer=select.value;
 if(chatRevision&&chatScope===composerScope){
  const allowed=new Set(chatPeers.map(item=>item.id));
  for(const id of textDrafts.keys())if(!allowed.has(id))textDrafts.delete(id);
 }
 if(chatRevision||chatScope!==composerScope)selectComposer(peer,chatScope);
 const selectedPeer=chatPeers.find(item=>item.id===peer);
 el('newChatGroup').hidden=!chatGroups||!chatPeers.some(item=>!item.group);
 el('editChatGroup').hidden=!selectedPeer?.editable;
 if(groupEditor&&(chatScope!==groupEditor.scope||chatRevision&&(!chatGroups||groupEditor.id&&!chatPeers.some(item=>item.id===groupEditor.id&&item.editable))))closeGroupEditor();
 if(groupEditor)el('chatGroupForm').querySelector('[type=submit]').disabled=!connected||!chatGroups||groupEditor.saving;
 if(!peer||!chatRevision)dialog=null;
 else if(dialog?.peer!==peer||dialog.revision!==chatRevision){
  dialog={peer,revision:chatRevision,messages:[],receipts:new Map(),before:null};
  if(chatPaging)void loadDialog(dialog);
 }
 const search=el('chatSearch').value.trim().toLocaleLowerCase('ru');
 const sorted=[...chatPeers].sort((a,b)=>a.name.localeCompare(b.name,'ru'));
 el('chatPeerList').replaceChildren(...sorted.filter(p=>p.name.toLocaleLowerCase('ru').includes(search)).map(p=>{
  const button=node('button',undefined,'chat-peer');button.type='button';
  button.setAttribute('aria-pressed',String(p.id===peer));
  button.append(node('span',p.group?p.name+' · группа':p.name));
  const count=unreadCounts.get(p.id);
  if(count)button.append(node('span',String(count),'chat-peer-count'));
  button.onclick=()=>{select.value=p.id;renderChat().catch(()=>{});};
  return button;
 }));
 el('chatPeerTitle').textContent=selectedPeer?.name||'Выберите диалог';
 const messages=new Map();
 const inDialog=message=>message.group?message.to===peer:(message.from===chatSelf&&message.to===peer)||(message.from===peer&&message.to===chatSelf);
 const live=chatMessages.filter(inDialog);
 if(dialog?.loaded){
  const tail=dialog.messages.at(-1);
  const index=live.findIndex(message=>message.id===tail?.id);
  const newer=index>=0?live.slice(index+1):live.filter(message=>!tail||message.time>tail.time);
  dialog.messages.push(...newer);
 }
 for(const message of dialog?.loaded?dialog.messages:live){
   const prior=messages.get(message.id);
   const receipt=dialog?.receipts.get(message.id);
   messages.set(message.id,{...prior,...message,
    deliveredAt:receipt?.deliveredAt??message.deliveredAt??prior?.deliveredAt,readAt:receipt?.readAt??message.readAt??prior?.readAt,
    deliveredCount:Math.max(receipt?.deliveredCount??0,message.deliveredCount??0,prior?.deliveredCount??0),
    readCount:Math.max(receipt?.readCount??0,message.readCount??0,prior?.readCount??0)});
 }
 const history=el('chatMessages');
 const {scrollHeight,scrollTop,clientHeight}=history;
 const atBottom=scrollHeight-scrollTop-clientHeight<24;
 const openCards=new Set(renderedDialog===dialog?Array.from(history.querySelectorAll('details[open]'),card=>card.dataset.messageId):[]);
 const unreadIds=new Set(chatUnread.map(m=>m.id));
 visibleChatIds=[];
 history.replaceChildren(...Array.from(messages.values(),m=>{
  const item=node('div',undefined,m.from===chatSelf?'chat-item own':'chat-item');
  if(m.group&&m.from!==chatSelf)item.append(node('strong',chatPeers.find(p=>p.id===m.from)?.name||'Коллега'));
  if(m.attachment){
   const button=node('button','Скачать '+m.attachment.name+' ('+Math.ceil(m.attachment.size/1024)+' КБ)');
   button.type='button';button.onclick=()=>downloadAttachment(m.attachment);item.append(button);
  }else if(Array.isArray(m.card)){
   const card=node('details',undefined,'chat-client-card');card.append(node('summary','Карточка клиента'));
   card.dataset.messageId=m.id;
   card.open=openCards.has(m.id);
   for(const field of m.card)card.append(callField(field));
   item.append(card);
  }else item.append(node('span',m.text));
  let receipt='';
  if(m.from===chatSelf)receipt=m.group&&m.recipientCount?
   ' · Доставлено '+m.deliveredCount+'/'+m.recipientCount+' · Прочитано '+m.readCount+'/'+m.recipientCount:
   ' · '+(m.readAt?'Прочитано':m.deliveredAt?'Доставлено':'Отправлено');
  item.append(node('small',new Date(m.time).toLocaleString()+receipt));
  if(m.from!==chatSelf&&unreadIds.has(m.id))visibleChatIds.push({id:m.id,item});
  return item;
 }));
 if(renderedDialog!==dialog||dialog?.initialPage||(!dialog?.prepended&&atBottom))history.scrollTop=history.scrollHeight;
 else if(dialog?.prepended)history.scrollTop=scrollTop+history.scrollHeight-scrollHeight;
 else history.scrollTop=scrollTop;
 if(dialog){dialog.prepended=false;dialog.initialPage=false;}
 renderedDialog=dialog;
 const older=el('olderMessages');
 older.hidden=!chatPaging||!dialog||Boolean(dialog.loaded&&dialog.before===null);
 older.disabled=Boolean(dialog?.loading);
 older.textContent=dialog?.loading?'Загружаем…':dialog?.loaded?'Загрузить предыдущие':'Загрузить историю';
 const historyStatus=el('chatHistoryStatus');
 historyStatus.textContent=dialog?.error||(!messages.size&&dialog?.loaded?'В диалоге пока нет сообщений.':'');
 historyStatus.hidden=!historyStatus.textContent;
 markVisibleChat();
 el('chatText').disabled=!peer;
 el('chatFile').disabled=!peer;
 el('sendChatFile').disabled=!peer||fileBusy;
 const draft=textDrafts.get(peer);
 el('chatForm').querySelector('button').disabled=!peer||Boolean(draft?.sending);
 el('chatStatus').textContent=draft?.status||chatError||(!chatPeers.length?'Других подключённых рабочих мест пока нет.':'История хранится на локальном шлюзе организации.');
}
el('olderMessages').onclick=()=>{if(dialog)loadDialog(dialog).catch(()=>{});};
el('chatMessages').addEventListener('scroll',markVisibleChat);
window.addEventListener('scroll',markVisibleChat);
el('chatPeer').onchange=()=>renderChat().catch(()=>{});
el('chatSearch').oninput=()=>renderChat().catch(()=>{});
window.addEventListener('focus',()=>renderChat().catch(()=>{}));
document.addEventListener('visibilitychange',()=>renderChat().catch(()=>{}));
el('chatForm').onsubmit=async event=>{
 event.preventDefault();
 const input=el('chatText'),to=el('chatPeer').value,text=input.value.trim();
 const draft=textDrafts.get(to);
 if(!draft||!text||to!==composerPeer||draft.sending)return;
 draft.sending=true;
 const button=el('chatForm').querySelector('button');button.disabled=true;
 draft.status='Отправляем…';
 el('chatStatus').textContent=draft.status;
 try{
  await draft.send({to,text});
  if(textDrafts.get(composerPeer)===draft&&input.value.trim()===text)input.value='';
  if(draft.text.trim()===text)draft.text='';
  draft.status='Сохранено на локальном шлюзе';
 }catch(error){draft.status=error.message||'Ошибка отправки';}
 finally{
  draft.sending=false;
  if(textDrafts.get(composerPeer)===draft){
   button.disabled=el('chatPeer').value!==composerPeer;
   el('chatStatus').textContent=draft.status;
  }
 }
};
async function renderExternalChannels(){
 const {externalChannels}=await chrome.storage.session.get('externalChannels');
 el('externalChannels').hidden=!externalChannels;
 for(const [id,count] of [['channelMax',externalChannels?.max],['channelVk',externalChannels?.vk]]){
  const badge=el(id);
  badge.textContent=count?'Есть уведомления':'Нет активных уведомлений';
  badge.dataset.active=String(Boolean(count));
 }
}
renderExternalChannels().catch(()=>{});
chrome.storage.onChanged.addListener((changes,area)=>{
 if(area==='session'&&changes.externalChannels)renderExternalChannels().catch(()=>{});
 if(area==='session'&&changes.clientFields)renderDisplaySettings().catch(()=>{});
 if(area==='session'&&dialog&&changes.chatReceipts){
  for(const receipt of changes.chatReceipts.newValue??[])dialog.receipts.set(receipt.id,receipt);
 }
 if(area==='session'&&(changes.chatMessages||changes.chatPeers||changes.chatSelf||changes.chatError||changes.chatUnread||changes.chatRevision||changes.chatTasks||changes.chatNote||changes.chatTemplates||changes.chatWorkflows||changes.chatPanelRequest))renderChat().catch(()=>{});
 if(area==='session'&&(changes.chatPeers||changes.chatCards||changes.chatTasks||changes.chatTemplates||changes.chatWorkflows||changes.callStates)&&!chatWindow)render().catch(()=>{});
 if(area==='local'||area==='session'&&(changes.calls||changes.connected||changes.connectionProblem)){
  screen().catch(()=>{});
 }
});
chrome.action.setBadgeText({text:''});
renderDisplaySettings().catch(()=>{});
screen().catch(()=>msg('Не удалось прочитать настройки.'));
renderChat().catch(()=>{});

const installedVersion=chrome.runtime.getManifest().version;
el('widgetVersion').textContent='Версия '+installedVersion;
el('updateDownload').href=pilotWidgetDownloads;
el('updateWidget').onclick=async()=>{
 const button=el('updateWidget'),status=el('updateStatus'),download=el('updateDownload');
 button.disabled=true;
 status.hidden=false;
 status.textContent='Проверяем обновления…';
 download.hidden=true;
 try{
  const result=await checkWidgetUpdate(chrome,installedVersion);
  if(result.state==='update'){
   status.textContent='Браузер устанавливает версию '+result.version+'…';
   chrome.runtime.reload();
  }else if(result.state==='pilot-update'){
   status.textContent='Доступна версия '+result.version+'. Скачайте ZIP, замените файлы в текущей папке виджета и перезагрузите его на странице расширений.';
   download.hidden=false;
  }else{
   status.textContent={
    latest:'Установлена актуальная версия.',
    'pilot-latest':'В кабинете пока нет более новой версии.',
    'pilot-unavailable':'Пакет обновления пока недоступен на сайте Call Bridge.',
    throttled:'Браузер недавно проверял обновления. Повторите позже.'
   }[result.state];
  }
 }catch{
  status.textContent='Не удалось проверить обновления. Попробуйте позже.';
 }finally{
  button.disabled=false;
 }
};

