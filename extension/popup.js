import {parseGateway,parseInvite,probeGateway,connectionScreen,checkWidgetUpdate,pilotWidgetDownloads} from './widget.mjs';
const el=id=>document.getElementById(id),msg=s=>el('message').textContent=s;
let editing=false,busy=false;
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
el('disconnect').onclick=async()=>{if(!confirm('Отключить рабочее место? Для повторного подключения нужно новое приглашение.'))return;await chrome.storage.local.remove(['address','token']);await chrome.storage.session.clear();editing=false;el('calls').replaceChildren();msg('Рабочее место отключено.');await screen();};
el('clear').onclick=async()=>{await chrome.storage.session.remove('calls');const active=await chrome.notifications.getAll();await Promise.all(Object.keys(active).map(id=>chrome.notifications.clear(id)));await chrome.action.setBadgeText({text:''});await render();};
async function render(){const {connected,calls=[]}=await chrome.storage.session.get(['connected','calls']);el('calls').replaceChildren();el('empty').hidden=calls.length>0;for(const c of calls){const a=node('article'),head=node('div',undefined,'callhead');head.append(node('span',c.source||'Телефон'),node('time',new Date(c.time).toLocaleTimeString()));a.append(head,node('div',c.phone||'Номер скрыт','number'));if(c.name)a.append(node('div',c.name,'muted'));const clients=Array.isArray(c.clients)?c.clients:[];for(const client of clients){const d=node('div',undefined,'client');if(client.name)d.append(node('div',client.name,'name'));for(const [label,value] of [['Организация',client.company],['Менеджер',client.manager],['Комментарий',client.note]])if(value)d.append(node('div',label+': '+value,'field'));a.append(d);}if(!clients.length)a.append(node('div','В локальной базе не найден','muted'));if(c.phone){const b=node('button','Копировать номер','copy');b.onclick=async()=>{try{await navigator.clipboard.writeText(c.phone);b.textContent='Скопировано';}catch{b.textContent='Не удалось скопировать';}};a.append(b);}el('calls').append(a);}}

chrome.storage.onChanged.addListener((c,a)=>{if(a==='session'||a==='local')screen().catch(()=>{});});chrome.action.setBadgeText({text:''});screen().catch(()=>msg('Не удалось прочитать настройки.'));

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
