const $=id=>document.getElementById(id);const secret=location.hash.slice(1);history.replaceState(null,'',location.pathname);let config;
async function api(path,data={}){const r=await fetch(path,{method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer '+secret},body:JSON.stringify(data)});const j=await r.json();if(!r.ok)throw Error(j.error||'Ошибка');return j;}
const msg=s=>$('message').textContent=s;
function node(tag,text){const e=document.createElement(tag);if(text!==undefined)e.textContent=text;return e;}
function button(text,fn){const b=node('button',text);b.onclick=()=>Promise.resolve().then(fn).catch(e=>msg(e.message));return b;}
async function change(a){config=await api('/change',a);render();msg('Сохранено');}
function render(){for(const kind of ['phones','workstations']){const root=$(kind);root.replaceChildren();for(const d of config[kind]){const p=node('p');p.append(node('strong',d.name+' — '+(d.enabled===false?'отключено':'активно')),button('Код подключения',async()=>{const r=await api('/pair-code',{kind,id:d.id});prompt('Одноразовый код, действует 5 минут',r.code);}),button('Переименовать',()=>{const name=prompt('Название',d.name);if(name!==null)return change({op:'rename',kind,id:d.id,name});}),button(d.enabled===false?'Включить':'Отключить',()=>change({op:'toggle',kind,id:d.id})),button('Сменить ключ',()=>{if(confirm('Старый ключ перестанет работать.'))return change({op:'rotate',kind,id:d.id});}),button('Удалить',()=>{if(confirm('Удалить устройство?'))return change({op:'delete',kind,id:d.id});}));root.append(p);}}
 const t=node('table'),head=node('tr');head.append(node('th','Телефон / место'));for(const w of config.workstations)head.append(node('th',w.name));t.append(head);
 for(const p of config.phones){const tr=node('tr');tr.append(node('td',p.name));for(const w of config.workstations){const td=node('td'),c=node('input');c.type='checkbox';c.dataset.phone=p.id;c.dataset.workstation=w.id;c.setAttribute('aria-label',p.name+' → '+w.name);c.checked=config.routes.some(r=>r.phone===p.id&&r.workstation===w.id);td.append(c);tr.append(td);}t.append(tr);}$('matrix').replaceChildren(t);
}
const bind=(id,fn)=>$(id).onclick=()=>Promise.resolve().then(fn).catch(e=>msg(e.message));
bind('addPhone',()=>change({op:'add',kind:'phones',name:$('phoneName').value}));
bind('addSeat',()=>change({op:'add',kind:'workstations',name:$('seatName').value}));
bind('all',()=>document.querySelectorAll('#matrix input').forEach(c=>c.checked=true));
bind('save',()=>change({op:'routes',routes:[...document.querySelectorAll('#matrix input:checked')].map(c=>({phone:c.dataset.phone,workstation:c.dataset.workstation}))}));
bind('reload',async()=>msg('Загружено уникальных номеров: '+(await api('/reload-excel')).count));
api('/config').then(c=>{config=c;render();}).catch(e=>msg(e.message+' — откройте ссылку из консоли шлюза.'));

async function refreshLicense(){const s=await api('/license-status');$('licenseStatus').textContent=s.activated?'Активирована':s.development?'Режим разработки':s.configured?'Требуется активация':'Адрес лицензирования ещё не настроен';$('activateLicense').disabled=s.activated||!s.configured;$('activationCode').disabled=$('activateLicense').disabled;}
bind('activateLicense',async()=>{const b=$('activateLicense');b.disabled=true;try{await api('/activate',{code:$('activationCode').value.trim()});$('activationCode').value='';msg('Активация выполнена');}finally{await refreshLicense();}});
refreshLicense().catch(e=>msg(e.message));

async function refreshSetup(){const s=await api('/setup-status');const steps=[['Лицензия',s.activated?'Установка активирована; подписка проверяется при подключении места':s.configured?'Введите код из личного кабинета':'Сервис лицензирования еще не настроен',s.activated],['Защищенная сеть',s.secure&&!s.localOnly?'TLS включен; проверьте доверие сертификату на устройствах':'Требуется настройка защищенной локальной сети',s.secure&&!s.localOnly],['Телефоны',s.phones+' настроено (не подтверждает подключение)',s.phones>0],['Рабочие места',s.connectedSeats+' подключено из '+s.seats+' настроенных',s.connectedSeats>0],['Распределение звонков',s.routes+' маршрутов',s.routes>0],['Excel (необязательно)',s.excelLoaded?'Файл присутствует':'Можно подключить позже',s.excelLoaded]];$('setupSteps').replaceChildren(...steps.map(([name,detail,ok])=>node('li',(ok?'✓ ':'')+name+' — '+detail)));$('setupAddress').textContent=s.addresses.length?'Возможные адреса шлюза: '+s.addresses.join(', ')+'. Используйте адрес, указанный в доверенном сертификате.':'Сетевой адрес пока не готов.';}
bind('refreshSetup',refreshSetup);refreshSetup().catch(e=>msg(e.message));
