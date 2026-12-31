const block=document.createElement('style');block.textContent='.dist-version{position:absolute;z-index:1;right:12px;top:10px;max-width:112px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:#8a998f;font-size:11px;line-height:34px;pointer-events:none;transition:opacity .2s var(--ease)}.dist-banner{margin:0 0 16px}.dist-banner pre{max-height:120px;overflow:auto;white-space:pre-wrap;color:var(--muted);font:inherit;margin:7px 0}.dist-progress{width:100%;height:8px;accent-color:var(--lime);margin:8px 0}.dist-prefs{border-top:1px solid var(--line);margin-top:20px;padding-top:15px}.dist-prefs label{display:block;color:var(--muted);margin:6px 0}.dist-available{position:fixed;right:max(16px,env(safe-area-inset-right));bottom:max(16px,env(safe-area-inset-bottom));z-index:20;border:1px solid var(--lime);padding:8px 12px;color:var(--lime);background:#18211c;box-shadow:0 4px 18px #0006;font-size:13px}.dist-available:not([hidden]){animation:dist-fade-in .24s ease-out both}@keyframes dist-fade-in{from{opacity:0}to{opacity:1}}@media(prefers-reduced-motion:reduce){.dist-available:not([hidden]){animation:none}}';document.head.append(block);
const side=document.querySelector('.side-bottom'),settings=document.querySelector('#preferences-tool'), main=document.querySelector('main');
const read=async(route,body)=>{const r=await fetch('/api/distribution/'+route,body===undefined?{}:{method:'POST',headers:{'X-Converter':'1','Content-Type':'application/json'},body:JSON.stringify(body)});if(!r.ok){const e=await r.json().catch(()=>({}));throw Error(e.error||'the local app is unavailable');}return r.json();};
let status,installed,skip='',seen='',pending=false,detailsOpen=false,manual=false,banner,prefs,version,available;
const size=n=>Number.isFinite(n)?(n/1048576).toFixed(n<10485760?1:0)+' mb':'';
const running=new Set(['checking','downloading','verifying','extracting','waiting','installing','restarting','switching','rollback']);
function click(id,fn){document.getElementById(id).onclick=fn;}
function setText(id,text){document.getElementById(id).textContent=text;}
function init(){
 version=document.createElement('div');version.className='dist-version';side.prepend(version);
 prefs=document.createElement('section');prefs.className='dist-prefs';prefs.innerHTML='<button class="secondary" id="dist-check">check for updates</button><label><input id="dist-prerelease" type="checkbox"> include prereleases</label><p class="notice" id="dist-settings-status" role="status"></p>';settings.append(prefs);
 banner=document.createElement('section');banner.className='section dist-banner';banner.hidden=true;
 banner.innerHTML='<div class="section-title"><h2 id="dist-title">update available</h2><button class="link-button" id="dist-later">later</button></div><p class="hint" id="dist-info"></p><pre id="dist-notes"></pre><progress class="dist-progress" id="dist-progress" max="100" aria-label="update progress"></progress><p id="dist-status" class="notice" role="status"></p><div class="actions"><button class="primary" id="dist-install">update now</button><button class="secondary" id="dist-cancel">cancel</button></div>';main.querySelector('.content').before(banner);
 available=document.createElement('button');available.id='dist-available';available.type='button';available.className='secondary dist-available';available.textContent='update available';available.hidden=true;available.setAttribute('aria-controls','dist-details');document.body.append(available);
 banner.id='dist-details';
 available.onclick=()=>{detailsOpen=true;render();banner.scrollIntoView({block:'nearest'});document.getElementById('dist-later').focus({preventScroll:true});};
 click('dist-check',async()=>{manual=true;skip='';setText('dist-settings-status','checking…');try{await read('check',{});await poll();}catch(e){setText('dist-settings-status',e.message);}});
 click('dist-later',()=>{const v=status.update?.version||status.installStatus?.version||status.version;skip=v;seen=status.installStatus?.updatedAt||status.installStatus?.stage||'';detailsOpen=false;render();});
 click('dist-install',async()=>{pending=true;render();try{await read('install',{});}catch(e){pending=false;setText('dist-status',e.message);document.getElementById('dist-install').disabled=false;}}); 
 click('dist-cancel',async()=>{try{await read('cancel',{});}catch(e){setText('dist-status',e.message);}});
 document.getElementById('dist-prerelease').onchange=async e=>{manual=true;try{await read('prerelease',{prerelease:e.target.checked});skip='';}catch(err){setText('dist-settings-status',err.message);}};
}
function render(){
 const u=status.update??{},s=status.installStatus??{},working=running.has(s.stage)||pending,final=['complete','error','cancelled','failed','rolled-back'].includes(s.stage);
 const outcome=s.updatedAt||s.stage;
 // A previous launch's saved success/error shouldn't cover the app again.
 const freshOutcome=final&&(!s.updatedAt||Date.now()-s.updatedAt<30000);
 if(running.has(s.stage)||final)pending=false;
 version.textContent='v'+status.version;document.getElementById('dist-prerelease').checked=status.prerelease;
 if(manual)setText('dist-settings-status',u.state==='checking'?'checking…':u.state==='current'?'you’re up to date':u.state==='offline'?u.message:u.state==='available'?'version '+u.version+' is available':'');
 const visible=working||(freshOutcome&&seen!==outcome&&(u.state!=='available'||s.stage==='complete'||skip!==u.version))||(detailsOpen&&u.state==='available'&&skip!==u.version);
 banner.hidden=!visible;
 available.hidden=visible||u.state!=='available'||skip===u.version;
 const done=freshOutcome&&!working&&seen!==outcome;
 setText('dist-title',working?'updating converter o’matic':done?(s.stage==='complete'?'updated successfully':s.stage==='cancelled'?'update cancelled':'update not installed'):'update available');
 setText('dist-info',u.state==='available'?status.version+' → '+u.version+' · '+size(u.size)+' download':status.version);
 setText('dist-notes',u.notes||'');
 document.getElementById('dist-notes').hidden=working||!u.notes;
 const progress=document.getElementById('dist-progress');progress.hidden=!working;
 if(Number.isFinite(s.percent)&&s.percent>=0)progress.value=s.percent;else progress.removeAttribute('value');
 const speed=Number.isFinite(s.speed)&&s.speed>0?' · '+size(s.speed)+'/s':'';
 setText('dist-status',working?((s.message||s.stage||'starting update')+speed):done?(s.message||''):'');
 document.getElementById('dist-install').hidden=working||u.state!=='available';
 document.getElementById('dist-install').disabled=working;
 document.getElementById('dist-cancel').hidden=!working||!s.cancellable;
 document.getElementById('dist-later').hidden=working;
}
async function poll(){try{status=await read('status');if(!installed){installed=true;init();}render();}catch{if(installed&&banner&&!banner.hidden&&running.has(status.installStatus?.stage))setText('dist-status','restarting the local app…');}}
function checkAfterOpening(){
 let scheduled=false,started=false;
 const schedule=()=>{
  if(started||scheduled||document.readyState!=='complete'||document.visibilityState!=='visible')return;
  scheduled=true;
  // A subsequent frame ensures the visible app has had a chance to paint first.
  requestAnimationFrame(()=>requestAnimationFrame(()=>{
    scheduled=false;
    if(document.visibilityState!=='visible')return;
    started=true;
    document.removeEventListener('visibilitychange',schedule);
    window.removeEventListener('load',schedule);
    void read('check',{}).then(poll).catch(()=>{});
  }));
 };
 document.addEventListener('visibilitychange',schedule);
 window.addEventListener('load',schedule);
 schedule();
}
await poll();
if(installed){checkAfterOpening();setInterval(poll,1200);}