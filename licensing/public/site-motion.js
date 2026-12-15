'use strict';

const paymentDestination = document.querySelector('#payment-destination');
if (paymentDestination) window.location.replace(paymentDestination.href);

for (const toggle of document.querySelectorAll('[data-password-toggle]')) {
 const password = document.getElementById(toggle.getAttribute('aria-controls'));
 if (!password) continue;
 toggle.hidden = false;
 toggle.addEventListener('click', () => {
  const reveal = password.type === 'password';
  password.type = reveal ? 'text' : 'password';
  toggle.textContent = reveal ? 'Скрыть пароль' : 'Показать пароль';
 });
}

const verifyEmailForm = document.querySelector('#verify-email-form');
const emailProof = verifyEmailForm ? /^#verify=([a-f0-9]{64})$/.exec(window.location.hash) : null;
if (emailProof) {
 window.history.replaceState(null, '', window.location.pathname + window.location.search);
 verifyEmailForm.elements.namedItem('code').value = emailProof[1];
 verifyEmailForm.requestSubmit();
}


(() => {
 const stage=document.querySelector('.signal-stage'),card=stage?.querySelector('.demo'),light=stage?.querySelector('.signal-follower');
 if(!stage||!card||!light)return;
 const media=matchMedia('(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)');
 let raf=0,point=null;
 const reset=()=>{if(raf)cancelAnimationFrame(raf);raf=0;point=null;stage.classList.remove('is-following');card.style.transform='';light.style.transform='';};
 const draw=()=>{raf=0;if(!point||!media.matches)return;const rect=stage.getBoundingClientRect();if(!rect.width||!rect.height)return;const x=Math.max(0,Math.min(rect.width,point.x-rect.left)),y=Math.max(0,Math.min(rect.height,point.y-rect.top));const dx=x/rect.width-.5,dy=y/rect.height-.5;card.style.transform='rotateY('+dx*10+'deg) rotateX('+(-dy*8)+'deg) translate3d('+dx*12+'px,'+dy*10+'px,0)';light.style.transform='translate3d('+(x-90)+'px,'+(y-90)+'px,0)';stage.classList.add('is-following');};
 stage.addEventListener('pointermove',e=>{if(!media.matches||e.pointerType!=='mouse')return;point={x:e.clientX,y:e.clientY};if(!raf)raf=requestAnimationFrame(draw);},{passive:true});
 stage.addEventListener('pointerleave',reset);stage.addEventListener('pointercancel',reset);media.addEventListener('change',reset);
})();

(() => {
 const hover=matchMedia('(hover: hover) and (pointer: fine)');
 for(const detail of document.querySelectorAll('.module-card')){
  let pinned=false;
  const summary=detail.querySelector('summary');
  summary.addEventListener('click',e=>{e.preventDefault();pinned=!pinned;detail.open=pinned;});
  detail.addEventListener('pointerenter',e=>{if(hover.matches&&e.pointerType==='mouse'&&!pinned)detail.open=true;});
  detail.addEventListener('pointerleave',()=>{if(!pinned&&!detail.contains(document.activeElement))detail.open=false;});
  detail.addEventListener('focusout',e=>{if(!pinned&&!detail.contains(e.relatedTarget))detail.open=false;});
 }
 const layout=document.querySelector('.story-layout');
 if(!layout||!('IntersectionObserver' in window))return;
 const steps=[...layout.querySelectorAll('[data-story]')],screens=[...layout.querySelectorAll('[data-screen]')],progress=[...layout.querySelectorAll('[data-progress]')];
 if(!steps.length||steps.length!==screens.length)return;
 const media=matchMedia('(min-width: 901px) and (prefers-reduced-motion: no-preference)');
 let raf=0,active='';
 const choose=()=>{raf=0;if(!media.matches)return;const target=innerHeight*.42;const step=steps.reduce((a,b)=>Math.abs(a.getBoundingClientRect().top+a.offsetHeight/2-target)<=Math.abs(b.getBoundingClientRect().top+b.offsetHeight/2-target)?a:b);const id=step.dataset.story;if(id===active)return;active=id;for(const x of steps)x.classList.toggle('current',x.dataset.story===id);for(const x of screens)x.hidden=x.dataset.screen!==id;for(const x of progress)x.classList.toggle('current',x.dataset.progress===id);};
 const schedule=()=>{if(media.matches&&!raf)raf=requestAnimationFrame(choose);};
 const reset=()=>{layout.classList.toggle('enhanced',media.matches);active='';schedule();};
 addEventListener('scroll',schedule,{passive:true});addEventListener('resize',schedule,{passive:true});media.addEventListener('change',reset);reset();
})();

(() => {
 let wizard = document.querySelector('#onboarding');
 if (!wizard) return;
 async function refresh() {
  if (document.hidden) return;
  try {
   const response = await fetch('/account/onboarding', {cache: 'no-store', redirect: 'error'});
   if (!response.ok) return;
   const page = new DOMParser().parseFromString(await response.text(), 'text/html');
   const next = page.querySelector('#onboarding');
   if (!next || next.innerHTML === wizard.innerHTML) return;
   const focused = wizard.contains(document.activeElement) ? document.activeElement : null;
   const destination = focused?.closest('a')?.getAttribute('href');
   const nextFocus = destination
    ? [...next.querySelectorAll('a')].find(link => link.getAttribute('href') === destination)
    : next.querySelector('summary');
   next.querySelector('details').open = wizard.querySelector('details').open;
   wizard.replaceWith(next);
   wizard = next;
   if (focused) (nextFocus || next.querySelector('summary')).focus({preventScroll: true});
  } catch {
   // Leave the last successful status visible until the next refresh.
  }
 }
 setInterval(refresh, 15000);
 document.addEventListener('visibilitychange', refresh);
})();
