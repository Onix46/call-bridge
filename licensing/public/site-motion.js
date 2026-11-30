'use strict';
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
