'use strict';
// A képernyőre SOHA nem kerül cím, előadó vagy borító: az app nem is ismeri őket, csak kódot és Spotify-azonosítót.
const $=id=>document.getElementById(id), LS=localStorage, API='https://api.spotify.com/v1';
const REDIRECT=location.origin+location.pathname.replace(/index\.html$/,'');
const SCOPE='streaming user-read-email user-read-private user-read-playback-state user-modify-playback-state';
let player=null, localId=null, stream=null, cur=null, playing=false, pos=0, dur=0, stamp=0, prevScreen='home', msgT, playSeq=0;

const show=s=>{document.querySelectorAll('section').forEach(e=>e.hidden=e.id!=='s-'+s); if(s!=='scan')stopCam();};
const say=(t,ms=6000)=>{$('msg').textContent=t;$('msg').hidden=false;clearTimeout(msgT);msgT=setTimeout(()=>$('msg').hidden=true,ms);};
const out=()=>JSON.parse(LS.out||'{"id":"local","name":"Ez a telefon"}');

// ---- belépés (PKCE, titkos kulcs nélkül)
const b64=b=>btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
async function login(){
  if(!window.SPOTIFY_CLIENT_ID) return say('Még hiányzik a Spotify-azonosító a config.js fájlból.');
  const v=b64(crypto.getRandomValues(new Uint8Array(48))), st=b64(crypto.getRandomValues(new Uint8Array(12)));
  LS.verifier=v; LS.state=st;
  const ch=b64(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(v)));
  location.href='https://accounts.spotify.com/authorize?'+new URLSearchParams({client_id:SPOTIFY_CLIENT_ID,response_type:'code',redirect_uri:REDIRECT,scope:SCOPE,state:st,code_challenge_method:'S256',code_challenge:ch});
}
async function tokenReq(p){
  const r=await fetch('https://accounts.spotify.com/api/token',{method:'POST',body:new URLSearchParams({client_id:SPOTIFY_CLIENT_ID,...p})});
  if(!r.ok){const e=new Error('token');e.status=r.status;throw e;}
  const j=await r.json(); LS.tok=j.access_token; LS.exp=Date.now()+(j.expires_in-120)*1000; if(j.refresh_token)LS.ref=j.refresh_token; return j.access_token;
}
let refreshing=null;
async function token(){
  if(LS.tok&&Date.now()<+LS.exp) return LS.tok;
  if(!LS.ref) throw new Error('login');
  refreshing??=tokenReq({grant_type:'refresh_token',refresh_token:LS.ref}).catch(e=>{ if(e.status===400||e.status===401){logout();} throw e;}).finally(()=>refreshing=null);
  return refreshing;
}
function logout(){['tok','exp','ref','verifier','state'].forEach(k=>LS.removeItem(k)); player?.disconnect(); player=null; localId=null; show('login');}
async function api(path,method='GET',body){
  const r=await fetch(API+path,{method,headers:{Authorization:'Bearer '+await token(),...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined});
  if(r.status===204||r.status===202) return null;
  const t=await r.text(); let j=null; try{j=JSON.parse(t)}catch{}
  if(!r.ok){const e=new Error(j?.error?.message||'hiba');e.status=r.status;e.reason=j?.error?.reason;throw e;}
  return j;
}

// ---- beépített lejátszó
function loadSDK(){
  if(window.Spotify||document.getElementById('sdk')) return;
  const s=document.createElement('script'); s.id='sdk'; s.src='https://sdk.scdn.co/spotify-player.js'; document.head.append(s);
}
window.onSpotifyWebPlaybackSDKReady=()=>{
  player=new Spotify.Player({name:'Zenekártya',getOAuthToken:cb=>token().then(cb).catch(()=>{}),volume:1});
  player.addListener('ready',({device_id})=>{localId=device_id;});
  player.addListener('not_ready',()=>{localId=null;});
  player.addListener('player_state_changed',s=>{
    if(!s||out().id!=='local'||!cur) return;
    pos=s.position; dur=s.duration; stamp=Date.now(); setPlaying(!s.paused);
  });
  player.addListener('autoplay_failed',()=>{setPlaying(false);say('Nyomd meg a lejátszás gombot.');});
  player.addListener('initialization_error',()=>say('Ebben a böngészőben nem megy a beépített lejátszó. Válassz másik eszközt a „Hol szóljon?” alatt.'));
  player.addListener('authentication_error',()=>say('A Spotify nem fogadta el a belépést. Lépj ki, majd be újra.'));
  player.addListener('account_error',()=>say('Ehhez teljes Spotify Premium kell.'));
  player.connect();
};
const wait=ms=>new Promise(r=>setTimeout(r,ms));
async function deviceId(){
  const o=out(); if(o.id!=='local') return o.id;
  for(let i=0;i<40&&!localId;i++) await wait(200);
  if(!localId) throw Object.assign(new Error('nodev'),{nodev:true});
  return localId;
}
async function play(code){
  const seq=++playSeq; cur=code; pos=0; dur=0; stamp=Date.now(); setPlaying(false); show('play'); $('time').textContent='Indul…';
  try{
    const id=await deviceId(), body={uris:['spotify:track:'+CARDS[code]],position_ms:0};
    for(let i=0;;i++){
      if(seq!==playSeq) return;
      try{ await api('/me/player/play?device_id='+encodeURIComponent(id),'PUT',body); break; }
      catch(e){ if(i<2&&(e.status===404||e.status>=500)){await wait(900);continue;} throw e; }
    }
    if(seq!==playSeq) return;
    pos=0; stamp=Date.now(); setPlaying(true);
    if(out().id!=='local') api('/me/player/repeat?state=off&device_id='+encodeURIComponent(id),'PUT').catch(()=>{});
  }catch(e){ if(seq===playSeq){setPlaying(false); $('time').textContent=''; explain(e);} }
}
function explain(e){
  if(e.message==='login') return logout();
  if(e.nodev) return say('A beépített lejátszó nem indult el. Próbáld újra, vagy válassz másik eszközt a „Hol szóljon?” alatt.',9000);
  if(e.status===404) return say('Ez az eszköz most nem elérhető. Nyisd meg rajta a Spotifyt, vagy válassz másikat.',9000);
  if(e.status===403) return say(e.reason==='PREMIUM_REQUIRED'?'Ehhez teljes Spotify Premium kell.':'A Spotify nem engedte a lejátszást. A fiókod fel van véve a fejlesztői oldalon?',9000);
  if(e.status===429) return say('Túl sok kérés ment ki. Várj fél percet.');
  say('Nem sikerült elindítani. Van internet?');
}
function setPlaying(p){playing=p;$('disc').classList.toggle('paused',!p);$('toggle').setAttribute('aria-label',p?'Szünet':'Lejátszás');}
async function toggle(){
  try{
    if(out().id==='local'&&player){ await player.activateElement?.(); if(!dur) return play(cur); await player.togglePlay(); return; }
    const id=encodeURIComponent(out().id); pos=now(); stamp=Date.now();
    if(playing){setPlaying(false); await api('/me/player/pause?device_id='+id,'PUT');}
    else{setPlaying(true); await api('/me/player/play?device_id='+id,'PUT');}
  }catch(e){explain(e);}
}
async function stop(){
  playSeq++; if(!cur) return; cur=null;
  try{ if(out().id==='local') await player?.pause(); else if(playing) await api('/me/player/pause?device_id='+encodeURIComponent(out().id),'PUT'); }catch{}
  setPlaying(false);
}
const now=()=>playing?pos+Date.now()-stamp:pos;
setInterval(()=>{ if(!cur||(!playing&&!pos)) return; const s=Math.floor(now()/1000); $('time').textContent=Math.floor(s/60)+':'+String(s%60).padStart(2,'0'); },500);

// ---- kamera
async function scan(){
  player?.activateElement?.(); // iPhone: a hangot egy koppintásnak kell engedélyeznie
  stop(); show('scan');
  try{ stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:'environment',width:{ideal:1280},height:{ideal:720}},audio:false}); }
  catch{ show('home'); return say('Nem érem el a kamerát. Engedélyezd a böngésző beállításaiban.'); }
  if($('s-scan').hidden) return stopCam();
  const v=$('video'); v.srcObject=stream; await v.play().catch(()=>{});
  const cv=document.createElement('canvas'), cx=cv.getContext('2d',{willReadFrequently:true}); let last=0, bad=0, big=false;
  const tick=t=>{
    if(!stream) return;
    if(t-last>110&&v.videoWidth){ last=t;
      const n=Math.min(v.videoWidth,v.videoHeight), z=Math.min(n,(big=!big)?600:400); cv.width=cv.height=z;
      cx.drawImage(v,(v.videoWidth-n)/2,(v.videoHeight-n)/2,n,n,0,0,z,z);
      const c=readCard(cx.getImageData(0,0,z,z).data,z,jsQR);
      if(c){ if(Object.hasOwn(CARDS,c)){ navigator.vibrate?.(60); stopCam(); play(c); return; } if(Date.now()-bad>4000){bad=Date.now();say('Ez nem ennek a paklinak a kártyája.',3000);} }
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}
function stopCam(){ stream?.getTracks().forEach(t=>t.stop()); stream=null; $('video').srcObject=null; }

// ---- eszközök
async function devices(){
  show('dev'); const box=$('devs'); box.replaceChildren();
  const add=(id,name)=>{const b=document.createElement('button'); b.textContent=name; b.setAttribute('aria-pressed',String(out().id===id));
    b.onclick=()=>{LS.out=JSON.stringify({id,name}); home();}; box.append(b);};
  add('local','Ez a telefon (beépített lejátszó)');
  try{ const j=await api('/me/player/devices'); for(const d of j.devices) if(d.id&&d.id!==localId&&!d.is_restricted) add(d.id,d.name); }catch(e){explain(e);}
}
function home(){ $('outline').textContent='Itt szól: '+out().name; show('home'); }

$('login').onclick=login; $('scan').onclick=scan; $('next').onclick=scan; $('cancel').onclick=home; $('toggle').onclick=toggle;
$('restart').onclick=()=>{player?.activateElement?.(); play(cur);}; $('pick').onclick=devices; $('refresh').onclick=devices; $('back').onclick=home; $('logout').onclick=logout;
(async()=>{
  const p=new URLSearchParams(location.search);
  if(p.has('code')||p.has('error')){
    history.replaceState(null,'',REDIRECT);
    if(p.get('code')&&p.get('state')===LS.state){ try{ await tokenReq({grant_type:'authorization_code',code:p.get('code'),redirect_uri:REDIRECT,code_verifier:LS.verifier}); }catch{ say('A belépés nem sikerült, próbáld újra.'); } }
    else say('A belépés megszakadt.');
    LS.removeItem('verifier'); LS.removeItem('state');
  }
  if(!LS.ref) return show('login');
  loadSDK(); home();
})();
