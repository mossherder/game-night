// Shared by every Game Night page: the kids' names and cartoon avatars, HTML escaping,
// and offline support / update checks. Loaded with a plain <script> before each page's own code.
window.GameNight = (() => {
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

/* ---------- the kids ---------- */
// Turn order and names, shared by every game. Renaming a kid in any game's setup updates them all.
const NAMES_KEY='bb-kids2';
const DEFAULT_NAMES=['Luka','Annakin','Psalm','Sullivan'];
function loadNames(){
  try{const n=JSON.parse(localStorage.getItem(NAMES_KEY)||'null');if(Array.isArray(n)&&n.length===4)return n.map(x=>String(x).slice(0,16))}catch(e){}
  return DEFAULT_NAMES.slice();
}
function saveNames(n){try{localStorage.setItem(NAMES_KEY,JSON.stringify(n))}catch(e){}}

const HAIR='#1f1510';
const KIDS=[
 {skin:'#c9926a',hair:'afro',shirt:'tie'},
 {skin:'#cf9d76',hair:'longcurl',shirt:'purple'},
 {skin:'#dcaa82',hair:'longwave',shirt:'gray'},
 {skin:'#a9714c',hair:'short',shirt:'sun'}];
let uid=0;
const C=(x,y,r)=>`<circle cx="${x}" cy="${y}" r="${r}"/>`;
function avatar(i){
  const k=KIDS[i],id='g'+(uid++);let back='',front='',shirt='',print='';
  if(k.hair==='afro'){back=[[50,30,27],[26,40,15],[74,40,15],[30,22,14],[70,22,14],[50,14,15],[22,54,9],[78,54,9]].map(a=>C(...a)).join('');front=[[38,32,8],[50,29,9],[62,32,8]].map(a=>C(...a)).join('')}
  if(k.hair==='longcurl'){let b=[[50,28,22],[32,30,12],[68,30,12]];for(let y=40;y<=88;y+=8){b.push([28,y,8],[72,y,8]);if(y>56)b.push([34,y+3,6],[66,y+3,6])}back=b.map(a=>C(...a)).join('');front=[[36,34,7],[44,30,7],[52,29,7],[60,30,7],[66,35,6]].map(a=>C(...a)).join('')}
  if(k.hair==='longwave'){back='<path d="M25 52 Q22 20 50 20 Q78 20 75 52 Q80 66 76 78 Q80 88 70 90 Q66 80 68 66 L32 66 Q34 80 30 90 Q20 88 24 78 Q20 66 25 52Z"/>';front='<path d="M29 48 Q30 24 50 24 Q70 24 71 48 Q66 36 56 35 Q50 42 40 37 Q33 40 29 48Z"/>'}
  if(k.hair==='short'){let b=[[50,28,11]];for(let a=195;a<=345;a+=18){const r=a*Math.PI/180;b.push([50+21*Math.cos(r),48+23*Math.sin(r),6.5])}back=b.map(a=>C(...a)).join('');front=[[40,31,6],[50,29,6],[60,31,6]].map(a=>C(...a)).join('')}
  const body='M16 110 C16 86 31 78 50 78 C69 78 84 86 84 110Z';
  if(k.shirt==='tie'){shirt=`<defs><linearGradient id="${id}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffd23f"/><stop offset=".35" stop-color="#ff9f1c"/><stop offset=".5" stop-color="#ffe066"/><stop offset=".7" stop-color="#f77f00"/><stop offset="1" stop-color="#ffd23f"/></linearGradient></defs><path d="${body}" fill="url(#${id})"/>`;print='<path d="M28 92 Q40 86 50 96 Q60 104 74 94" stroke="#3d405b" stroke-width="2.5" fill="none" opacity=".7"/>'}
  if(k.shirt==='purple'){shirt=`<path d="${body}" fill="#17172a"/>`;print='<rect x="38" y="86" width="24" height="22" rx="5" fill="#4c3fd1"/><circle cx="50" cy="96" r="5" fill="#cfd3ff"/>'}
  if(k.shirt==='gray'){shirt=`<path d="${body}" fill="#bfc2ca"/>`;print='<circle cx="50" cy="95" r="8.5" fill="#e0302b"/>'}
  if(k.shirt==='sun'){shirt=`<path d="${body}" fill="#14141c"/>`;print='<circle cx="50" cy="96" r="10" fill="#f2b632"/><circle cx="50" cy="96" r="10" fill="none" stroke="#c1272d" stroke-width="2"/>'}
  return `<svg viewBox="0 0 100 110" aria-hidden="true"><g fill="${HAIR}">${back}</g>${shirt}${print}
   <rect x="44" y="64" width="12" height="16" rx="4" fill="${k.skin}"/>
   <ellipse cx="50" cy="50" rx="19" ry="21" fill="${k.skin}"/>
   <circle cx="30.5" cy="52" r="4" fill="${k.skin}"/><circle cx="69.5" cy="52" r="4" fill="${k.skin}"/>
   <g fill="${HAIR}">${front}</g>
   <circle cx="43" cy="51" r="2.8" fill="#24150e"/><circle cx="57" cy="51" r="2.8" fill="#24150e"/>
   <circle cx="44" cy="50" r=".9" fill="#fff"/><circle cx="58" cy="50" r=".9" fill="#fff"/>
   <circle cx="38" cy="58" r="3.4" fill="#ff7a6b" opacity=".35"/><circle cx="62" cy="58" r="3.4" fill="#ff7a6b" opacity=".35"/>
   <path d="M43 59 Q50 66 57 59 Z" fill="#fff" stroke="#6a2b1d" stroke-width="1.6" stroke-linejoin="round"/></svg>`;
}

/* ---------- updates ----------
   Home Screen apps usually resume instead of relaunching, so check for a new version whenever the
   page comes back to the foreground. When a new version takes over, reload once.
   canReload(): return false while the game is mid-move; call the returned function once it is safe.
   beforeReload(): save the game first. */
function watchForUpdates({root='../',canReload=()=>true,beforeReload=()=>{}}={}){
  let ready=false,reloading=false;
  const retry=()=>{
    if(!ready||reloading||!canReload())return;
    reloading=true;try{beforeReload()}catch(e){}location.reload();
  };
  if(!('serviceWorker' in navigator))return retry;
  const hadController=!!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange',()=>{
    if(!hadController)return; // first install: nothing to refresh
    ready=true;retry();
  });
  navigator.serviceWorker.register(root+'sw.js',{scope:root,updateViaCache:'none'}).then(reg=>{
    document.addEventListener('visibilitychange',()=>{if(!document.hidden)reg.update().catch(()=>{})});
  }).catch(()=>{});
  return retry;
}

return {esc,loadNames,saveNames,avatar,watchForUpdates};
})();
