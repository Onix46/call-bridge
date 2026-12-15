const $ = id => document.getElementById(id);
const secret = location.hash.slice(1);
history.replaceState(null, '', location.pathname);
let config;
let setup;
let onlineWorkstations = null;

async function request(path, data = {}, contentType = 'application/json') {
 const response = await fetch(path, {
  method:'POST',
  headers:{'Content-Type':contentType, Authorization:'Bearer ' + secret},
  body:contentType === 'application/json' ? JSON.stringify(data) : data
 });
 if (!response.ok) {
  const result = await response.json().catch(() => ({}));
  throw Error(result.error || 'Запрос не выполнен');
 }
 return response;
}
async function api(path, data) {
 return (await request(path, data)).json();
}
const msg = text => { $('message').textContent = text; };
const run = (fn, onError = msg) => Promise.resolve().then(fn).catch(error => onError(error.message));
const bind = (id, fn, onError) => { $(id).onclick = () => run(fn, onError); };
function node(tag, text) {
 const element = document.createElement(tag);
 if (text !== undefined) element.textContent = text;
 return element;
}
function button(text, fn) {
 const element = node('button', text);
 element.onclick = () => run(fn);
 return element;
}
async function change(action, { refresh = true } = {}) {
 config = await api('/change', action);
 renderDevices();
 if (refresh) {
  msg('Сохранено');
  await refreshSetup();
 }
}
function updateWorkstationLabels() {
 for (const label of $('workstations').querySelectorAll('[data-workstation-id]')) {
  const online = onlineWorkstations?.has(label.dataset.workstationId);
  label.textContent = online === undefined ? 'Статус связи уточняется' :
   online ? 'Виджет подключён' : 'Виджет не подключён';
  label.classList.toggle('connected', online === true);
 }
}
function renderDevices() {
 for (const kind of ['phones', 'workstations']) {
  const phone = kind === 'phones';
  const root = $(kind);
  root.replaceChildren();
  if (!config[kind].length) root.append(node('p', phone ? 'Телефонов пока нет' : 'Рабочих мест пока нет'));
  for (const device of config[kind]) {
   const disabled = device.enabled === false;
   const update = (op, data = {}) => change({op, kind, id:device.id, ...data});
   const card = node('div');
   card.className = 'device';
   const name = node('p');
   name.className = 'device-name';
   name.append(node('strong', device.name), disabled ? ' · отключено' : '');
   if (!phone && !disabled) {
    const label = node('span');
    label.className = 'connection-status';
    label.dataset.workstationId = device.id;
    name.append(' ', label);
   }
   const connect = button(phone ? 'Подключить по QR' : 'Пригласить сотрудника', () => openInvite(phone ? phoneInvite : seatInvite, device.id));
   connect.disabled = disabled;
   const advanced = node('details');
   const actions = node('div');
   actions.className = 'actions';
   const code = button('Код вручную', async () => {
    const result = await api('/pair-code', {kind, id:device.id});
    prompt('Одноразовый код, действует 5 минут', result.code);
   });
   code.disabled = disabled;
   const rename = button('Переименовать', () => {
     const name = prompt('Название', device.name);
     if (name !== null) return update('rename', {name});
    });
   actions.append(code,
    button(disabled ? 'Включить' : 'Отключить', () => update('toggle')),
    button('Сменить ключ', () => {
     if (confirm('Старый ключ перестанет работать.')) return update('rotate');
    }),
    button('Удалить', () => {
     if (confirm('Удалить устройство?')) return update('delete');
    }));
   advanced.append(node('summary', 'Управление устройством'), actions);
   card.append(name, connect, rename, advanced);
   root.append(card);
  }
 }
 updateWorkstationLabels();
 renderRoutes();
}
function renderRoutes() {
 const matrix = $('matrix');
 const [phone] = config.phones;
 const [workstation] = config.workstations;
 const hasDevices = Boolean(phone && workstation);
 const simple = hasDevices && config.phones.length === 1 && config.workstations.length === 1 &&
  phone.enabled !== false && workstation.enabled !== false && !config.routes.length;
 $('routePrerequisites').hidden = hasDevices;
 $('quickRoute').hidden = !simple;
 $('routeMatrix').hidden = !hasDevices || simple;
 if (simple) $('quickRouteSummary').textContent = 'Звонки с «' + phone.name + '» будут поступать на «' + workstation.name + '».';
 $('routeStatus').hidden = true;
 if (!hasDevices || simple) {
  matrix.replaceChildren();
  return;
 }
 const table = node('table');
 const head = table.createTHead().insertRow();
 head.append(node('th', 'Телефон / место'));
 for (const workstation of config.workstations) {
  const cell = node('th', workstation.name);
  cell.scope = 'col';
  head.append(cell);
 }
 const body = table.createTBody();
 for (const phone of config.phones) {
  const row = body.insertRow();
  const label = node('th', phone.name);
  label.scope = 'row';
  row.append(label);
  for (const workstation of config.workstations) {
   const input = node('input');
   input.type = 'checkbox';
   input.dataset.phone = phone.id;
   input.dataset.workstation = workstation.id;
   input.setAttribute('aria-label', phone.name + ' → ' + workstation.name);
   input.checked = config.routes.some(route => route.phone === phone.id && route.workstation === workstation.id);
   row.insertCell().append(input);
  }
 }
 matrix.replaceChildren(table);
}
function addDevice(formId, inputId, kind) {
 const form = $(formId);
 form.onsubmit = event => {
  event.preventDefault();
  const submit = form.querySelector('button');
  submit.disabled = true;
  return run(async () => {
   try {
    await change({op:'add', kind, name:$(inputId).value});
    form.reset();
    $(inputId).focus();
   } finally { submit.disabled = false; }
  });
 };
}
addDevice('phoneForm', 'phoneName', 'phones');
addDevice('seatForm', 'seatName', 'workstations');
bind('all', () => document.querySelectorAll('#matrix input').forEach(input => { input.checked = true; }));
function routeFeedback(text) {
 const status = $('routeStatus');
 status.textContent = text;
 status.hidden = false;
}
async function saveRoutes(id, action) {
 const control = $(id);
 control.disabled = true;
 try {
  await change(action, { refresh:false });
  const count = config.routes.length;
  routeFeedback(count === 1 ? 'Маршрут сохранён.' : count ? 'Сохранено маршрутов: ' + count + '.' : 'Маршруты очищены.');
  await refreshReadiness().catch(() => {});
  if (!$('routeNext').hidden) $('routeNext').focus();
 } finally {
  control.disabled = false;
 }
}
bind('saveFirstRoute', () => saveRoutes('saveFirstRoute', {
 op:'first-route', phone:config.phones[0].id, workstation:config.workstations[0].id
}), routeFeedback);
bind('save', () => saveRoutes('save', {op:'routes', routes:[...document.querySelectorAll('#matrix input:checked')].map(input => ({
 phone:input.dataset.phone, workstation:input.dataset.workstation
}))}), routeFeedback);

function fillAddresses(select, addresses) {
 const selected = select.value;
 select.replaceChildren(...addresses.map(address => new Option(address, address)));
 if (addresses.includes(selected)) select.value = selected;
}
function renderExcel(excel) {
 $('excelStatus').textContent = excel.error ? 'Не удалось перечитать clients.xlsx. Ранее загруженная база сохранена.' :
  excel.loaded ? 'Уникальных номеров в базе: ' + excel.count : 'Клиентская база пока не загружена.';
}
function updateHealthLink() {
 $('healthLink').href = $('networkAddress').value + '/health';
}
let readinessKey;
function renderReadiness(state) {
 const ready = state.addresses.length > 0;
 const steps = [
  ['license', 'Лицензия', state.activated ? 'Установка активирована' : 'Войдите в аккаунт или введите код активации',
   state.activated, 'Открыть лицензию'],
  ['network', 'Защищённая сеть', ready ? 'Шлюз доступен по HTTPS' : state.tls.reason || 'Сетевой адрес отсутствует в сертификате',
   ready, 'Настроить сеть'],
  ['workstationSettings', 'Рабочие места', state.seats ? 'В сети: ' + state.connectedSeats + ' из ' + state.seats : 'Создайте рабочее место для виджета',
   state.connectedSeats > 0, state.seats ? 'Подключить виджет' : 'Создать рабочее место'],
  ['phoneSettings', 'Телефоны', state.phones ? 'На связи: ' + state.connectedPhones + ' из ' + state.phones : 'Добавьте Android-телефон',
   state.connectedPhones > 0, state.phones ? 'Подключить телефон по QR' : 'Добавить телефон'],
  ['routes', 'Маршруты', state.routes ? 'Сохранено маршрутов: ' + state.routes : 'Укажите, куда должны поступать звонки',
   state.routeReady, state.routes ? 'Проверить настройки маршрута' : 'Настроить маршрут'],
  ['excel', 'Excel', state.excel.loaded ? 'Уникальных номеров: ' + state.excel.count : 'Базу можно добавить позже',
   state.excel.loaded]
 ];
 const next = steps.find(([id, , , done]) => !done && id !== 'excel');
 const key = JSON.stringify([steps, state.testConfirmed]);
 $('onboardingTest').disabled = !state.routeReady;
 $('routeNext').hidden = !state.routeReady;
 if (key === readinessKey) return;
 readinessKey = key;
 const focused = document.activeElement?.getAttribute('href');
 const stepsRoot = $('setupSteps');
 const restoreFocus = stepsRoot.contains(document.activeElement);
 stepsRoot.replaceChildren(...steps.map(([id, name, detail, done]) => {
  const row = node('li');
  const link = node('a');
  link.href = '#' + id;
  link.className = 'step-link';
  if (next?.[0] === id) link.setAttribute('aria-current', 'step');
  const icon = node('span', done ? '✓' : '○');
  icon.className = done ? 'done' : '';
  const arrow = node('span', '→');
  icon.setAttribute('aria-hidden', 'true');
  arrow.setAttribute('aria-hidden', 'true');
  link.append(icon, node('strong', name), arrow, node('small', detail));
  row.append(link);
  return row;
 }));
 if (restoreFocus) [...stepsRoot.querySelectorAll('a')].find(link => link.getAttribute('href') === focused)?.focus({preventScroll:true});
 const completed = !next && state.testConfirmed;
 $('nextTitle').textContent = completed ? 'Настройка завершена' : 'Следующий шаг';
 $('nextHint').textContent = next?.[2] ?? (completed ? 'Виджет подтвердил получение тестового звонка.' : 'Убедитесь, что звонок по маршруту появляется в виджете.');
 const action = $('nextAction');
 action.hidden = completed;
 action.href = '#' + (next?.[0] ?? 'testCallStep');
 action.textContent = next?.[4] ?? 'Проверить доставку звонка';
 $('nextStep').hidden = false;
}

let setupRequest = 0;
async function refreshReadiness() {
 const requestId = ++setupRequest;
 try {
  const state = await api('/setup-status');
  if (requestId === setupRequest) {
   onlineWorkstations = Array.isArray(state.connectedWorkstationIds) ? new Set(state.connectedWorkstationIds) : null;
   updateWorkstationLabels();
   renderReadiness(state);
  }
  return state;
 } catch (error) {
  if (requestId === setupRequest) {
   onlineWorkstations = null;
   updateWorkstationLabels();
  }
  throw error;
 }
}
async function refreshSetup() {
 setup = await refreshReadiness();
 const ready = Boolean(setup.addresses.length);
 $('setupAddress').textContent = ready ? 'Шлюз доступен по адресу, указанному в сертификате.' :
  'В окне настройки Call Bridge нажмите «Подключить устройства». Снова открыть окно можно через «Пуск» → Call Bridge → «Мастер настройки сети».';
 $('networkReady').hidden = !ready;
 $('localCa').hidden = !setup.caFingerprint;
 $('externalCa').hidden = Boolean(setup.caFingerprint);
 $('caFingerprint').textContent = setup.caFingerprint || '';
 fillAddresses($('networkAddress'), setup.addresses);
 if (ready) updateHealthLink();
 renderExcel(setup.excel);
 renderCrm(setup.crm);
}
$('networkAddress').onchange = updateHealthLink;
bind('refreshSetup', () => Promise.all([refreshSetup(), refreshLicense()]));
bind('testCall', async () => {
 const result = await api('/test-call');
 $('testCallStatus').textContent = 'Отправлено на рабочих мест: ' + result.count + '. Проверьте карточку в виджете.';
}, error => { $('testCallStatus').textContent = error; });
bind('copyHealth', async () => {
 await navigator.clipboard.writeText($('healthLink').href);
 msg('Ссылка для проверки HTTPS скопирована.');
});
bind('downloadCa', async () => {
 const response = await request('/trust-certificate');
 const link = node('a');
 link.href = URL.createObjectURL(await response.blob());
 link.download = 'callbridge-ca.cer';
 link.click();
 setTimeout(() => URL.revokeObjectURL(link.href), 1000);
});

function renderCrm(state) {
 $('crmForm').hidden = !state.available;
 $('crmDisable').hidden = !state.enabled;
 $('crmState').textContent = state.enabled ? 'Подключён' :
  (state.available ? 'Подключение не настроено' : 'Сначала активируйте Call Bridge Server.');
}

async function updateCrm(webhook) {
 $('crmSave').disabled = $('crmDisable').disabled = true;
 try {
  renderCrm(await api('/crm-config', {webhook}));
  $('crmForm').reset();
  $('crmStatus').textContent = webhook ? 'Битрикс24 подключён.' : 'Битрикс24 отключён.';
 } finally {
  $('crmSave').disabled = $('crmDisable').disabled = false;
 }
}
const crmError = error => { $('crmStatus').textContent = error; };
$('crmForm').onsubmit = event => {
 event.preventDefault();
 run(() => updateCrm($('crmWebhook').value), crmError);
};
bind('crmDisable', () => updateCrm(null), crmError);

async function updateExcel(action) {
 $('uploadExcel').disabled = $('reload').disabled = true;
 try {
  renderExcel(await action());
  await refreshSetup();
 } finally {
  $('uploadExcel').disabled = $('reload').disabled = false;
 }
}
$('excelForm').onsubmit = event => {
 event.preventDefault();
 return run(async () => {
  const file = $('excelFile').files[0];
  if (!file || !/\.xlsx$/i.test(file.name) || !file.size || file.size > 8 * 1024 * 1024) {
   throw Error('Выберите файл .xlsx размером до 8 МБ');
  }
  if ((setup?.excel.loaded || setup?.excel.error) && !confirm('Заменить текущую клиентскую базу этим файлом?')) return;
  await updateExcel(async () => {
   const response = await request('/import-excel', file, 'application/octet-stream');
   $('excelForm').reset();
   return response.json();
  });
 }, text => { $('excelStatus').textContent = text; });
};
bind('reload', () => updateExcel(() => api('/reload-excel')), text => { $('excelStatus').textContent = text; });

let deviceBusy = false;
let deviceTimer;
let deviceGeneration = 0;
async function refreshLicense() {
 const state = await api('/license-status');
 $('deviceStart').hidden = state.activated;
 $('deviceStart').disabled = !state.configured || deviceBusy;
 $('licenseLogout').hidden = !state.activated;
 const link = $('accountLink');
 link.hidden = !state.loginUrl;
 if (state.loginUrl) {
  const url = new URL(state.loginUrl);
  if (url.protocol !== 'https:' || url.username || url.password) throw Error('Неверный адрес кабинета');
  link.href = url.href;
 } else link.removeAttribute('href');
 $('licenseStatus').textContent = state.activated ? 'Активирована' : state.development ? 'Режим разработки' :
  state.configured ? 'Требуется активация' : 'Адрес лицензирования ещё не настроен';
 const account = $('licenseAccount');
 account.hidden = !state.activated;
 account.textContent = state.accountEmail
  ? 'Аккаунт шлюза: ' + state.accountEmail
  : 'Не удалось определить аккаунт шлюза. Проверьте связь с сайтом.';
 $('activateLicense').disabled = $('activationCode').disabled = state.activated || !state.configured;
}
bind('licenseLogout', async () => {
 if (!confirm('Выйти из аккаунта на этом шлюзе? Доставка звонков в виджет приостановится до следующего входа. Телефоны, рабочие места и маршруты сохранятся.')) return;
 const button = $('licenseLogout');
 button.disabled = true;
 try {
  await api('/license-logout');
  $('activationCode').value = '';
  msg('Вы вышли из аккаунта шлюза. Нажмите «Войти в аккаунт». Если сайт откроется под прежним email, выберите «Войти в другой аккаунт».');
  await Promise.all([refreshLicense(), refreshSetup()]);
 } finally {
  button.disabled = false;
 }
});
bind('activateLicense', async () => {
 $('activateLicense').disabled = true;
 try {
  await api('/activate', {code:$('activationCode').value.trim()});
  $('activationCode').value = '';
  msg('Активация выполнена');
 } finally {
  await refreshLicense();
  await refreshSetup();
 }
});
function finishDevice() {
 deviceGeneration++;
 clearTimeout(deviceTimer);
 deviceBusy = false;
 $('devicePanel').hidden = true;
 $('deviceLink').removeAttribute('href');
 $('deviceCheck').textContent = '';
}
async function pollDevice(generation) {
 if (generation !== deviceGeneration) return;
 try {
  const result = await api('/device-poll');
  if (generation !== deviceGeneration) return;
  if (result.activated) {
   finishDevice();
   msg('Программа активирована');
   await refreshLicense();
   await refreshSetup();
   return;
  }
  $('deviceMessage').textContent = 'Ожидаем подтверждение на сайте…';
  deviceTimer = setTimeout(() => pollDevice(generation), 5000);
 } catch (error) {
  if (generation !== deviceGeneration) return;
  finishDevice();
  msg(error.message + ' — начните вход заново или воспользуйтесь кодом.');
  await refreshLicense().catch(error => msg(error.message));
 }
}
$('deviceStart').onclick = () => {
 if (deviceBusy) return;
 const tab = window.open('about:blank', '_blank');
 if (tab) tab.opener = null;
 run(() => startDeviceLogin(tab));
};
async function startDeviceLogin(tab) {
 if (deviceBusy) return;
 deviceBusy = true;
 $('deviceStart').disabled = true;
 const generation = ++deviceGeneration;
 try {
  const result = await api('/device-start');
  const url = new URL(result.url);
  if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/device') throw Error('Неверный адрес входа');
  $('deviceLink').href = url.href;
  $('deviceCheck').textContent = result.check;
  $('devicePanel').hidden = false;
  if (tab && !tab.closed) tab.location.replace(url.href);
  $('deviceMessage').textContent = 'Подтвердите подключение в открывшейся вкладке.';
  deviceTimer = setTimeout(() => pollDevice(generation), 5000);
 } catch (error) {
  if (tab && !tab.closed) tab.close();
  finishDevice();
  msg(error.message);
  await refreshLicense();
 }
}
bind('deviceCancel', async () => {
 await api('/device-cancel');
 finishDevice();
 await refreshLicense();
});

const phoneInvite = {
 dialog:$('qrDialog'), address:$('qrAddress'), create:$('makeQr'), status:$('qrStatus'), path:'/phone-qr',
 clear() { $('qrImage').hidden = true; $('qrImage').removeAttribute('src'); },
 show(result) {
  if (typeof result.qr !== 'string' || !result.qr.startsWith('data:image/png;base64,')) throw Error('Некорректный QR-код');
  $('qrImage').src = result.qr;
  $('qrImage').hidden = false;
  this.status.textContent = 'QR-код готов к сканированию.';
 }
};
const seatInvite = {
 dialog:$('seatInviteDialog'), address:$('seatInviteAddress'), create:$('createSeatInvite'), status:$('seatInviteStatus'), path:'/workstation-invite',
 clear() {
  $('seatInviteText').value = '';
  $('seatInviteText').hidden = true;
  $('copySeatInvite').disabled = true;
 },
 show(result) {
  $('seatInviteText').value = result.invite;
  $('seatInviteText').hidden = false;
  $('copySeatInvite').disabled = false;
  this.status.textContent = 'Приглашение готово к отправке.';
 }
};
function clearInvite(invite) {
 const generation = Symbol();
 invite.generation = generation;
 clearTimeout(invite.timer);
 invite.clear();
 return generation;
}
async function issueInvite(invite) {
 const generation = clearInvite(invite);
 invite.create.disabled = true;
 invite.status.textContent = 'Создаём приглашение…';
 try {
  const result = await api(invite.path, {id:invite.id, address:invite.address.value});
  if (invite.generation !== generation) return;
  invite.show(result);
  invite.timer = setTimeout(() => {
   clearInvite(invite);
   invite.status.textContent = 'Приглашение истекло. Создайте новое.';
  }, result.expiresIn * 1000);
 } catch (error) {
  if (invite.generation === generation) invite.status.textContent = error.message;
 } finally {
  invite.create.disabled = false;
 }
}
async function openInvite(invite, id) {
 if (invite.dialog.open) return;
 const state = await api('/setup-status');
 if (invite.dialog.open) return;
 if (!state.addresses.length) throw Error('Сначала настройте «Защищённую локальную сеть»');
 clearInvite(invite);
 invite.id = id;
 fillAddresses(invite.address, state.addresses);
 invite.status.textContent = '';
 invite.dialog.showModal();
 if (state.addresses.length === 1) await issueInvite(invite);
}
for (const invite of [phoneInvite, seatInvite]) {
 invite.create.onclick = () => issueInvite(invite);
 invite.dialog.addEventListener('close', () => clearInvite(invite));
 invite.address.onchange = () => {
  clearInvite(invite);
  invite.status.textContent = 'Создайте приглашение для выбранного адреса.';
 };
}
bind('copySeatInvite', async () => {
 const input = $('seatInviteText');
 try {
  await navigator.clipboard.writeText(input.value);
  seatInvite.status.textContent = 'Приглашение скопировано.';
 } catch {
  input.focus();
  input.select();
  seatInvite.status.textContent = 'Нажмите Ctrl+C, чтобы скопировать приглашение.';
 }
}, text => { seatInvite.status.textContent = text; });

run(async () => {
 const state = await api('/config');
 config = state;
 renderDevices();
 await Promise.all([refreshSetup(), refreshLicense()]);
 setInterval(() => {
  if (!document.hidden) void refreshReadiness().catch(() => {});
 }, 5000);
}, text => {
 if (text !== 'Нет доступа') return msg(text);
 msg('Нет доступа. В Windows выберите «Открыть локальную панель» в меню значка Call Bridge рядом с часами. Если шлюз запущен из терминала, откройте ссылку, которую он показал при запуске.');
});

bind('onboardingTest', async () => {
 await api('/onboarding-test-call');
 $('testCallStatus').textContent = 'Звонок отправлен по маршруту. Проверьте карточку в виджете.';
}, error => { $('testCallStatus').textContent = error; });
