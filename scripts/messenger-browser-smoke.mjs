import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {randomBytes, randomUUID} from 'node:crypto';
import {once} from 'node:events';
import {mkdir, mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {fileURLToPath} from 'node:url';

const gatewayOnly = process.argv[2] === '--gateway-only';
if (!gatewayOnly && !process.argv[2]) {
 throw Error('Usage: node scripts/messenger-browser-smoke.mjs <unpacked-widget-directory>|--gateway-only');
}
const folder = gatewayOnly ? null : resolve(process.argv[2]);
if (folder) assert.equal(JSON.parse(await readFile(join(folder, 'manifest.json'), 'utf8')).manifest_version, 3);

const serverPath = fileURLToPath(new URL('../local-server/server.mjs', import.meta.url));
const requireGateway = createRequire(serverPath);
const WebSocket = requireGateway('ws');
const ExcelJS = requireGateway('exceljs');
const directory = await mkdtemp(join(tmpdir(), 'call-bridge-messenger-'));
const data = join(directory, 'data');
const address = 'ws://127.0.0.1:8765/ws';
const origin = 'http://127.0.0.1:8765';
const device = (id, name) => ({id, name, token: randomBytes(32).toString('hex')});
const colleague = device('peer', 'Алексей');
const workstation = device('widget', 'Ольга');
const phone = device('phone', 'Тестовый телефон');
const caller = '+79000000000';
const customer = 'Тестовый заказ';
const order = '0007';
let gateway, context;
const peers = [];

async function waitFor(get, label) {
 const end = Date.now() + 12000;
 while (Date.now() < end) {
  const found = await get();
  if (found) return found;
  await delay(50);
 }
 throw Error('Timed out waiting for '+label);
}

async function connect(seat) {
 const socket = new WebSocket(address, {handshakeTimeout: 5000});
 const frames = [];
 peers.push(socket);
 socket.on('message', raw => frames.push(JSON.parse(raw.toString())));
 await once(socket, 'open');
 socket.send(seat.token);
 await waitFor(() => frames.some(frame => frame.type === 'chat-history'), 'workstation history');
 return {
  send(type, fields) {
   const requestId = randomUUID();
   socket.send(JSON.stringify({type, requestId, ...fields}));
   return requestId;
  },
  frame(type, matches) {
   return waitFor(() => frames.find(frame => frame.type === type && (!matches || matches(frame))), type);
  },
  frames
 };
}

async function placeCall(id=randomUUID()) {
 const response = await fetch(origin+'/call', {
  method:'POST', headers:{Authorization:'Bearer '+phone.token,'Content-Type':'application/json'},
  body:JSON.stringify({id,phone:caller,time:Date.now()}), signal:AbortSignal.timeout(5000)
 });
 assert.equal(response.status, 200);
}

async function callState(id,state,token=phone.token) {
 const response=await fetch(origin+'/call-control',{
  method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
  body:JSON.stringify({calls:[{id,state}]}),signal:AbortSignal.timeout(5000)
 });
 return {status:response.status,...await response.json()};
}

async function startFixture() {
 const chat = join(data, 'chat-data', 'unactivated');
 await mkdir(chat, {recursive:true});
 await writeFile(join(data, 'local-config.json'), JSON.stringify({
  phones:[phone], workstations:[colleague, workstation], routes:[{phone:phone.id,workstation:workstation.id}]
 }));
 const history = Array.from({length:65}, (_, index) => ({
  id:randomUUID(), from:colleague.id, to:workstation.id, text:'Сообщение '+index,
  time:Date.now()-65+index, deliveredAt:1, readAt:1
 }));
 await writeFile(join(chat, 'messages.json'), JSON.stringify(history));
 const book = new ExcelJS.Workbook();
 const sheet = book.addWorksheet('Клиенты');
 sheet.addRow(['Телефон', 'Клиент', 'Номер заказа']);
 sheet.addRow([caller, customer, order]);
 await book.xlsx.writeFile(join(data, 'clients.xlsx'));

 gateway = spawn(process.execPath, [serverPath], {
  cwd:data, windowsHide:true, stdio:['ignore','pipe','pipe'],
  env:{...process.env,CALL_BRIDGE_UNSAFE_TEST_ONLY:'1',CALL_BRIDGE_BIND:'127.0.0.1',CALL_BRIDGE_OPEN_ADMIN:'',CALL_BRIDGE_TLS_CERT:'',CALL_BRIDGE_TLS_KEY:'',CALL_BRIDGE_DISCOVERY:''}
 });
 let ready = '', failure;
 gateway.on('error', error => {failure = error.code;});
 gateway.stdout.on('data', chunk => {ready = (ready+chunk).slice(-4096);});
 gateway.stderr.on('data', chunk => {if (String(chunk).includes('EADDRINUSE')) failure = 'EADDRINUSE';});
 await waitFor(() => {
  if (failure || gateway.exitCode !== null) {
   throw Error('Isolated gateway could not start. Its loopback ports 8765 and 8766 must be free.');
  }
  return ready.includes('127.0.0.1:8766/#') && ready.includes('Local gateway port 8765: HTTP isolated test only');
 }, 'the isolated gateway');
}

async function shareAttachment(groupId) {
 const response = await fetch(origin+'/chat-files', {
  method:'POST', headers:{Authorization:'Bearer '+colleague.token,'Content-Type':'application/octet-stream',
   'X-File-Name':encodeURIComponent('Проверка.txt'),'X-Chat-To':encodeURIComponent(groupId),'X-Upload-Id':randomUUID()},
  body:'Содержимое тестового файла',signal:AbortSignal.timeout(5000)
 });
 assert.equal(response.status, 201);
 const file = await response.json();
 const download = await fetch(origin+'/chat-files/'+file.id,{headers:{Authorization:'Bearer '+workstation.token},signal:AbortSignal.timeout(5000)});
 assert.equal(await download.text(), 'Содержимое тестового файла');
}

async function testFixture(peer) {
 const widget = await connect(workstation);
 const requestId = widget.send('chat-page',{peer:colleague.id});
 const page = await widget.frame('chat-page', reply => reply.requestId === requestId);
 assert.equal(page.messages.length, 30);
 assert.equal(page.messages[0].text, 'Сообщение 35');
 await placeCall();
 const call = await widget.frame('call');
 assert.equal(call.clients[0].fields.find(field => field.label === 'Номер заказа').value, order);
 const requestIdGroup = peer.send('chat-group-save',{name:'Цех',members:[workstation.id]});
 const group = await peer.frame('chat-group-saved', reply => reply.requestId === requestIdGroup);
 await shareAttachment(group.id);
 console.log('PASS: isolated workstation, paginated history, Excel call and shared group attachment');
}

async function testBrowser(peer) {
 const {chromium, expect} = await import('@playwright/test');
 const executablePath = process.env.CB_BROWSER_EXECUTABLE;
 context = await chromium.launchPersistentContext(join(directory,'browser'), {
  ...(executablePath ? {executablePath} : {channel:'chromium'}),
  headless:process.env.CB_BROWSER_HEADLESS==='1', args:['--disable-extensions-except='+folder,'--load-extension='+folder]
 });
 const worker = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker',{timeout:15000});
 await worker.evaluate(async ({token,address}) => {
  await chrome.storage.local.set({token,address,callDisplay:{mode:'full'}});
 }, {token:workstation.token,address});
 await expect.poll(() => worker.evaluate(async () => Boolean((await chrome.storage.session.get('chatRevision')).chatRevision))).toBe(true);

 const page = await context.newPage();
 const extensionOrigin = 'chrome-extension://'+new URL(worker.url()).host;
 await page.goto(extensionOrigin+'/popup.html#chat-window');
 await page.bringToFront();
 const log = page.locator('#chatMessages');
 const messages = log.locator('.chat-item');
 const older = page.locator('#olderMessages');
 await expect(messages).toHaveCount(30);
 await older.click();
 await expect(messages).toHaveCount(60);
 await expect(messages.first()).toContainText('Сообщение 5');
 await older.click();
 await expect(messages).toHaveCount(65);
 await expect(older).toBeHidden();

 await log.evaluate(list => {list.scrollTop = 0;});
 const text = 'Сообщение для проверки прочтения';
 const sent = peer.send('chat-send',{to:workstation.id,text});
 const {id} = await peer.frame('chat-accepted', reply => reply.requestId === sent);
 const receipt = (field) => frame => frame.receipts.some(candidate => candidate.id === id && candidate[field]);
 await peer.frame('chat-receipts', receipt('deliveredAt'));
 await expect(messages).toHaveCount(66);
 assert.ok(!peer.frames.some(frame => frame.type === 'chat-receipts' && receipt('readAt')(frame)));
 await log.evaluate(list => {list.scrollTop = list.scrollHeight;});
 await peer.frame('chat-receipts', receipt('readAt'));
 console.log('PASS: history paginated and the incoming message was read only after it came into view');

 const composer = page.locator('#chatForm');
 await composer.locator('textarea').fill('Личный ответ');
 await composer.getByRole('button',{name:'Отправить',exact:true}).click();
 await peer.frame('chat-message', frame => frame.message.text === 'Личный ответ');
 await expect(composer.locator('textarea')).toHaveValue('');

 await page.getByRole('button',{name:'Создать группу',exact:true}).click();
 const groupForm = page.locator('#chatGroupForm');
 await groupForm.getByLabel('Название группы').fill('Цех');
 await groupForm.getByRole('checkbox',{name:colleague.name}).check();
 await groupForm.getByRole('button',{name:'Сохранить группу',exact:true}).click();
 await expect(page.locator('#chatPeerTitle')).toHaveText('Цех');
 const draft=composer.locator('textarea');
 const attachment=page.locator('#chatFile');
 await draft.fill('Черновик для группы');
 await attachment.setInputFiles({name:'group-draft.txt',mimeType:'text/plain',buffer:Buffer.from('fixture')});
 await page.locator('#chatPeerList').getByRole('button',{name:colleague.name,exact:true}).click();
 await expect(page.locator('#chatPeerTitle')).toHaveText(colleague.name);
 await expect(draft).toHaveValue('');
 assert.equal(await attachment.evaluate(input=>input.files.length),0);
 await draft.fill('Личный черновик');
 await page.locator('#chatPeerList').getByRole('button',{name:'Цех · группа',exact:true}).click();
 await expect(draft).toHaveValue('Черновик для группы');
 assert.equal(await attachment.evaluate(input=>input.files.length),0);
 await composer.locator('textarea').fill('Ответ в группе');
 await composer.getByRole('button',{name:'Отправить',exact:true}).click();
 const group = await peer.frame('chat-message', frame => frame.message.group && frame.message.text === 'Ответ в группе');
 await expect(messages.last()).toContainText('Ответ в группе');
 await shareAttachment(group.message.to);
 await expect(log.getByRole('button',{name:/Проверка\.txt/})).toBeVisible();

 await page.locator('#toggleTasks').click();
 await page.getByText('Новое поручение',{exact:true}).click();
 const taskForm = page.locator('#chatTaskForm');
 await taskForm.getByLabel('Исполнитель').selectOption(colleague.id);
 await taskForm.getByLabel('Название',{exact:true}).fill('Проверить накладную');
 await taskForm.getByRole('button',{name:'Назначить',exact:true}).click();
 const {task} = await peer.frame('chat-task', frame => frame.task.title === 'Проверить накладную');
 await expect(page.locator('#chatTaskList')).toContainText('Назначено');
 peer.send('chat-task-update',{id:task.id,revision:task.revision,status:'done'});
 await expect(page.locator('#chatTaskList')).toContainText('Выполнено');

 const opening = context.waitForEvent('page',{timeout:15000});
 await placeCall();
 const call = await opening;
 await expect(call).toHaveURL(extensionOrigin+'/popup.html#call-window');
 const share = call.locator('.client-share');
 await share.getByText('Передать карточку коллеге',{exact:true}).click();
 await share.getByRole('combobox',{name:'Получатель карточки'}).selectOption(colleague.id);
 await share.getByRole('checkbox',{name:/Номер телефона/}).uncheck();
 await share.getByRole('checkbox',{name:/Клиент/}).uncheck();
 await share.getByRole('button',{name:'Отправить карточку',exact:true}).click();
 const card = await peer.frame('chat-message', frame => Array.isArray(frame.message.card));
 assert.deepEqual(card.message.card,[{label:'Номер заказа',value:order}]);
 console.log('PASS: direct reply, group message, task completion and selected Excel field shared from a call card');

 const live=randomUUID();
 assert.equal((await callState(live,'ringing',workstation.token)).status,401);
 await callState(live,'ringing');
 const unrelated=peer.send('call-command',{id:phone.id+':'+live,action:'answer'});
 await peer.frame('chat-error',frame=>frame.requestId===unrelated);
 await placeCall(live);
 const target=call.locator('article').first();
 await target.getByRole('button',{name:'Принять вызов'}).click();
 const answer=await waitFor(async()=>(await callState(live,'ringing')).commands.find(command=>command.action==='answer'),'answer command');
 assert.equal(answer.call,live);
 await callState(live,'active');
 await target.getByRole('button',{name:'Завершить звонок'}).click();
 await waitFor(async()=>(await callState(live,'active')).commands.find(command=>command.action==='hangup'),'hangup command');
 await callState(live,'ended');
 await expect(target.getByRole('button',{name:'Завершить звонок'})).toHaveCount(0);

 const rejectCall=randomUUID();
 await callState(rejectCall,'ringing');
 await placeCall(rejectCall);
 await target.getByRole('button',{name:'Отклонить'}).click();
 await waitFor(async()=>(await callState(rejectCall,'ringing')).commands.find(command=>command.action==='reject'),'reject command');
 await callState(rejectCall,'ended');

 await target.getByRole('button',{name:'Создать поручение'}).click();
 const callForm=call.locator('#callTaskForm');
 await expect(callForm.getByLabel('Исполнитель')).toHaveValue(workstation.id);
 await callForm.getByLabel('Название').fill('Перезвонить клиенту');
 await callForm.getByLabel('Срок',{exact:true}).fill('2037-01-08T12:00');
 await callForm.getByRole('switch').check();
 await callForm.getByRole('button',{name:'Создать',exact:true}).click();
 await expect(call.locator('#callActionStatus')).toHaveText('Поручение сохранено.');
 const taskItem=page.locator('.chat-task').filter({hasText:'Перезвонить клиенту'});
 await expect(taskItem).toContainText('12:00');
 await expect(taskItem).toContainText('Напоминание включено');
 const remind=peer.send('chat-task-create',{to:workstation.id,title:'Срок наступил',dueAt:Date.now()-1,remind:true,submissionId:randomUUID()});
 const reminder=await peer.frame('chat-task-saved',frame=>frame.requestId===remind);
 await expect.poll(()=>worker.evaluate(async id=>Boolean((await chrome.storage.local.get('taskReminderState')).taskReminderState?.sent?.includes(id)),reminder.id)).toBe(true);

 await page.getByRole('button',{name:'Блокнот',exact:true}).click();
 const note=page.locator('#personalNoteText');
 await note.fill('Личная рабочая заметка');
 await page.locator('#personalNoteForm').getByRole('button',{name:'Сохранить',exact:true}).click();
 await expect(page.locator('#personalNoteStatus')).toHaveText('Сохранено.');
 await page.reload();
 await page.getByRole('button',{name:'Блокнот',exact:true}).click();
 await expect(note).toHaveValue('Личная рабочая заметка');
 await page.locator('#toggleTasks').click();
 await page.locator('#taskComposer > summary').click();
 await page.locator('#taskTitle').fill('Выплата зарплаты');
 await page.locator('#taskDue').fill(new Date(Date.now()+7*86400000).toISOString().slice(0,10)+'T12:00');
 await page.locator('#taskRepeat').selectOption('monthly');
 await page.locator('#taskRemind').check();
 await page.locator('#taskStepsEditor summary').click();
 await page.locator('#taskSteps').fill('Сверить суммы\nОтправить ведомость');
 await page.locator('#saveTaskTemplate').click();
 await expect(page.locator('#chatTaskStatus')).toHaveText('Шаблон сохранён.');
 await page.locator('#taskTitle').clear();
 await page.locator('#taskSteps').clear();
 await page.locator('#taskRepeat').selectOption('');
 await page.locator('#taskTemplates').getByRole('button',{name:'Выплата зарплаты',exact:true}).click();
 await expect(page.locator('#taskTitle')).toHaveValue('Выплата зарплаты');
 await expect(page.locator('#taskRepeat')).toHaveValue('monthly');
 await expect(page.locator('#taskRemind')).toBeChecked();
 await expect(page.locator('#taskSteps')).toHaveValue('Сверить суммы\nОтправить ведомость');
 await page.locator('#chatTaskForm').getByRole('button',{name:'Назначить',exact:true}).click();
 const recurring=page.locator('.chat-task').filter({hasText:'Выплата зарплаты'});
 await expect(recurring).toHaveCount(1);
 await expect(recurring.first()).toContainText('Каждый месяц');
 await recurring.first().getByRole('checkbox',{name:'Сверить суммы'}).check();
 await expect(recurring.first().getByRole('group',{name:'Чек-лист · 1 из 2'})).toBeVisible();
 await recurring.first().getByRole('combobox').selectOption('done');
 await expect(recurring).toHaveCount(2);
 await expect(recurring.first().getByRole('checkbox',{name:'Сверить суммы'})).not.toBeChecked();
 await expect(recurring.getByRole('button',{name:'Остановить повтор'})).toHaveCount(1);
 page.once('dialog',dialog=>dialog.accept());
 await recurring.getByRole('button',{name:'Остановить повтор'}).click();
 await expect(recurring.getByRole('button',{name:'Остановить повтор'})).toHaveCount(0);

 await target.getByRole('button',{name:'Итог разговора',exact:true}).click();
 const outcomeForm=call.locator('#callOutcomeForm');
 await outcomeForm.locator('textarea').fill('Клиенту отправлено предложение');
 await outcomeForm.getByRole('button',{name:'Сохранить как шаблон',exact:true}).click();
 await expect(call.locator('#callOutcomeStatus')).toHaveText('Шаблон сохранён.');
 await outcomeForm.locator('textarea').clear();
 await outcomeForm.getByRole('button',{name:'Клиенту отправлено предложение',exact:true}).click();
 await expect(outcomeForm.locator('textarea')).toHaveValue('Клиенту отправлено предложение');
 await outcomeForm.getByRole('button',{name:'Сохранить итог',exact:true}).click();
 await expect(call.locator('#callOutcomeStatus')).toHaveText('Итог сохранён.');
 await outcomeForm.getByRole('button',{name:'Закрыть',exact:true}).click();
 await placeCall();
 await expect(call.locator('article')).toHaveCount(4);
 await target.getByRole('button',{name:'Итог разговора',exact:true}).click();
 await expect(call.locator('#previousCallOutcome')).toContainText('Клиенту отправлено предложение');
 await target.getByRole('button',{name:'Перезвонить',exact:true}).click();
 await call.getByRole('button',{name:'Через час',exact:true}).click();
 await expect(call.locator('#callOutcomeStatus')).toContainText('Итог сохранён. Напоминание о звонке');
 await expect(outcomeForm.locator('textarea')).toHaveValue('Клиент попросил перезвонить.');
 await expect(page.locator('.chat-task').filter({hasText:'Перезвонить: '})).toContainText('Напоминание включено');


  const channelReport=(channels,token=phone.token)=>fetch(origin+'/phone-presence',{
  method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
  body:JSON.stringify({channels}),signal:AbortSignal.timeout(5000)
 });
 assert.equal((await channelReport({max:1,vk:2},workstation.token)).status,401);
 assert.equal((await channelReport({max:100,vk:2})).status,400);
 assert.equal((await channelReport({max:1,vk:0})).status,200);
 await expect(call.locator('#channelMax')).toHaveText('Есть уведомления');
 await expect(call.locator('#channelVk')).toHaveText('Нет активных уведомлений');
 await expect(call.getByRole('link',{name:'Открыть MAX'})).toHaveAttribute('href','https://web.max.ru/');
 await expect.poll(()=>worker.evaluate(async ()=>Boolean((await chrome.notifications.getAll())['channel:max']))).toBe(true);
 assert.ok(!peer.frames.some(frame=>frame.type==='channel-notifications'));
 assert.equal((await channelReport({max:0,vk:2})).status,200);
 await expect(call.locator('#channelVk')).toHaveText('Есть уведомления');
 await expect(call.locator('#channelMax')).toHaveText('Нет активных уведомлений');
 assert.equal((await channelReport(null)).status,200);
 await expect(call.locator('#externalChannels')).toBeHidden();
 console.log('PASS: Android channel indicators, desktop notice, and workstation route isolation');
 const other=await connect(colleague);
 assert.equal((await other.frame('chat-history')).notes.text,'');
 console.log('PASS: call actions, callback due time and reminder, private notes, recurring tasks, task and call outcome templates');

}

try {
 await startFixture();
 const peer = await connect(colleague);
 if (gatewayOnly) await testFixture(peer);
 else await testBrowser(peer);
} finally {
 try {
  if (context) await context.close();
 } finally {
  for (const socket of peers) socket.terminate();
  if (gateway?.pid && gateway.exitCode === null && gateway.signalCode === null) {
   const exited = once(gateway,'exit');
   gateway.kill();
   await exited;
  }
  await rm(directory,{recursive:true,force:true});
 }
}
