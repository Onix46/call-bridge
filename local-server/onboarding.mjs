import {readFileSync, renameSync, writeFileSync} from 'node:fs';

const fields = ['workstation', 'widget', 'phone', 'route', 'test'];

export function onboardingReporter(settings, {
 request = fetch, now = () => Math.floor(Date.now() / 1000)
} = {}) {
 const endpoint = new URL(settings.endpoint);
 endpoint.pathname = '/v1/onboarding';
 const file = 'onboarding-' + settings.installation + '.json';
 let saved = {};
 try { saved = JSON.parse(readFileSync(file, 'utf8')); } catch {}
 const status = Object.fromEntries(fields.map(key => [key, Number.isSafeInteger(saved?.[key]) ? saved[key] : 0]));
 const lifetime = new AbortController();
 let pending = false;
 let timer;
 let lastAttempt = -Infinity;

 async function send() {
  if (lifetime.signal.aborted) return;
  if (pending) return schedule();
  pending = true;
  lastAttempt = now();
  try {
   await request(endpoint, {
    method: 'POST', redirect: 'error', signal: AbortSignal.any([lifetime.signal, AbortSignal.timeout(8000)]),
    headers: {Authorization: 'Bearer ' + settings.token, 'Content-Type': 'application/json'},
    body: JSON.stringify(status)
   });
  } catch {
   // Local delivery continues. Periodic reporting retries with the current progress.
  } finally { pending = false; }
 }

 function schedule() {
  if (timer || lifetime.signal.aborted) return;
  timer = setTimeout(() => {
   timer = undefined;
   void send();
  }, Math.max(100, (lastAttempt + 10 - now()) * 1000));
  timer.unref();
 }

 return {
  mark(key) {
   if (lifetime.signal.aborted) return;
   const first = !status[key];
   const current = now();
   if (!first && (key === 'test' || status[key] >= current - 60)) return;
   status[key] = current;
   // Store milestones locally so an outage followed by a restart cannot lose them.
   if (first) {
    try {
     writeFileSync(file + '.tmp', JSON.stringify(status), {mode: 0o600});
     renameSync(file + '.tmp', file);
    } catch { console.warn('Не удалось сохранить статус настройки Call Bridge.'); }
   }
   schedule();
  },
  schedule,
  testConfirmed: () => Boolean(status.test),
  stop() {
   lifetime.abort();
   clearTimeout(timer);
  }
 };
}
