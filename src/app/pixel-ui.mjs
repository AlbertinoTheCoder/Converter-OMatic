import {geometry,dimension} from '/pixel/core.mjs';
export function initPixelScaler({mount,recordHistory}){
 const style=document.createElement('style');style.textContent=".px-tool .drop{min-height:110px}.px-tool .drop strong{display:block}.px-tool .px-source{margin:12px 0 0;overflow-wrap:anywhere}.px-settings{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;margin:17px 0 12px}.px-tool [hidden]{display:none!important}.px-tool select,.px-tool input[type=number]{background:#14151b;width:100%;border:1px solid var(--line);border-radius:8px;color:#eee;padding:10px;font:inherit}.px-checks{display:flex;flex-wrap:wrap;gap:14px;font-size:13px;margin:8px 0}.px-checks label{display:flex;gap:6px;align-items:center}.px-tool [type=checkbox]{accent-color:var(--lime)}.px-view-tools{display:flex;gap:7px;flex-wrap:wrap;margin:15px 0 8px;align-items:center}.px-view-tools .secondary{padding:7px 10px}.px-views{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}.px-views figure{margin:0;min-width:0}.px-views figcaption{font-size:13px;color:var(--muted);margin-bottom:5px}.px-viewport{height:clamp(125px,25vw,250px);overflow:auto;border:1px solid var(--line);border-radius:9px;cursor:grab;background:conic-gradient(#2c2d36 25%,#202128 0 50%,#2c2d36 0 75%,#202128 0) 0 0/18px 18px;touch-action:none;overscroll-behavior:contain}.px-viewport:active{cursor:grabbing}.px-inner{display:grid;place-items:center;min-width:100%;min-height:100%;width:max-content}.px-art{position:relative;line-height:0}.px-art img{display:block;max-width:none;image-rendering:pixelated;pointer-events:none}.px-art.px-grid::after{content:'';position:absolute;inset:0;pointer-events:none;background-image:linear-gradient(to right,#ffffff52 1px,transparent 1px),linear-gradient(to bottom,#ffffff52 1px,transparent 1px);background-size:var(--px-step) var(--px-step)}.px-status{margin:10px 0;font-size:13px;overflow-wrap:anywhere}.px-warning{color:#ffd47d}.px-tool progress{width:100%;height:8px;accent-color:var(--lime)}@media(max-width:470px){.px-settings{gap:9px;grid-template-columns:1fr 1fr}.px-settings .field:first-child{grid-column:1/-1}.px-viewport{height:135px}.px-view-tools .secondary{padding:6px 8px}.px-view-tools{gap:4px}}";document.head.append(style);
 const select=(id,label,opts)=>'<div class="field"><label for="px-'+id+'">'+label+'</label><select id="px-'+id+'">'+opts.map(([v,n])=>'<option value="'+v+'">'+n+'</option>').join('')+'</select></div>';
 const number=(id,label,step)=>'<div class="field" id="px-'+id+'-wrap" hidden><label for="px-'+id+'">'+label+'</label><input id="px-'+id+'" type="number" step="'+step+'" min="'+step+'"></div>';
 const check=(id,label,on)=>'<label id="px-'+id+'-label"><input id="px-'+id+'" type="checkbox" '+(on?'checked':'')+'>'+label+'</label>';
 const view=(id)=>'<figure><figcaption id="px-'+id+'-label">'+id+'</figcaption><div class="px-viewport"><div class="px-inner"><div class="px-art"><img alt="'+id+' sprite" draggable="false"></div></div></div></figure>';
 mount.innerHTML='<section class="section px-tool"><div class="section-title"><h2>pixel art scaler</h2><span class="hint">no ai · runs locally</span></div><div class="drop" tabindex="0" aria-label="drop or paste an image"><input id="px-files" type="file" accept=".png,.jpg,.jpeg,.webp,.gif" hidden><strong>drop or paste a sprite</strong><p><button id="px-browse" type="button">browse files</button></p><span class="hint">png, jpg, webp or gif</span></div><p class="px-source hint" hidden></p><div id="px-work" hidden><div class="px-settings">'+select('algorithm','algorithm',[['nearest','nearest neighbor'],['cleanedge','cleanedge'],['xbr','xbr'],['scale2x','scale2x']])+select('format','export format',[])+select('preset','size',[])+number('factor','custom scale',.01)+number('width','width (px)',1)+number('height','height (px)',1)+'</div><div class="px-checks">'+check('lock','lock aspect ratio',true)+check('snap','snap to pixel-perfect scales',true)+'</div><p class="hint" id="px-size"></p><p class="px-status px-warning" id="px-warning" hidden></p><div class="px-view-tools"><button class="secondary" id="px-fit" type="button">fit to view</button><button class="secondary" id="px-actual" type="button">actual size</button><button class="secondary" id="px-out" aria-label="zoom out" type="button">−</button><button class="secondary" id="px-in" aria-label="zoom in" type="button">+</button>'+check('grid','pixel grid',false)+'</div><div class="px-views">'+view('original')+view('scaled')+'</div><div class="actions"><button class="primary" id="px-download" type="button" disabled>download png</button></div></div><button class="danger" id="px-cancel" type="button" hidden>cancel</button><progress id="px-progress" aria-label="pixel scaling progress" max="100" hidden></progress><p class="px-status" id="px-status" role="status"></p></section>';
 const q=s=>mount.querySelector(s),el=id=>q('#px-'+id);
 const drop=q('.drop'), input=el('files'), work=el('work'), status=el('status'), progress=el('progress');
 const views=[...mount.querySelectorAll('.px-viewport')], imgs=views.map(v=>v.querySelector('img'));
 const algorithm=el('algorithm'),preset=el('preset'),format=el('format');
 let source=null,originalUrl='',result=null,resultUrl='',meta=null,pending=null;
 let timer,worker,task=0,running=false,zoom=null,active=false,total,dimsAxis='width',opExport;
 function message(text='',err=false){status.textContent=text;status.classList.toggle('error-text',err);}
 function activity(on,n=null){running=on;progress.hidden=!on;el('cancel').hidden=!on;el('download').disabled=on||!result;if(n==null)progress.removeAttribute('value');else progress.value=n;}
 function unlink(){if(resultUrl)URL.revokeObjectURL(resultUrl);resultUrl='';imgs[1].removeAttribute('src');result=null;}
 function stop(){task++;clearTimeout(timer);worker?.terminate();worker=null;opExport?.abort();opExport=null;activity(false);}
 function open(f){
  if(!f)return;
  if(f.size>64*1024*1024){message('images are limited to 64 mb',true);return;}
  stop();unlink();meta=null;total=null;pending=null;source=f;work.hidden=true;
  const info=q('.px-source');info.hidden=false;info.textContent=f.name;
  if(originalUrl)URL.revokeObjectURL(originalUrl);originalUrl=URL.createObjectURL(f);imgs[0].src=originalUrl;
  zoom=null;start();
 }
 function start(){
  if(!source)return;
  const id=++task;
  worker=new Worker('/pixel/worker.js');
  const w=worker;
  activity(true);message(meta?'updating preview…':'reading image…');
  w.onerror=()=>{if(id===task){activity(false);message('could not start the pixel worker',true);}};
  w.onmessage=({data:m})=>{
   if(id!==task)return;
   if(m.kind==='loaded'){
    if(!meta){meta=m;syncInputs(true);work.hidden=false;}
    render();
   }else if(m.kind==='progress'){
    activity(true,m.progress==null?null:Math.round(m.progress*100));message(m.text+'…');
   }else if(m.kind==='result'){
    if(timer){clearTimeout(timer);timer=null;render();return;}
    unlink();result=m.blob;resultUrl=URL.createObjectURL(result);imgs[1].src=resultUrl;
    total={w:m.w,h:m.h};
    activity(false,100);message((meta.indexed&&algorithm.value==='nearest'&&!meta.gif?'indexed palette preserved · ':'')+(meta.gif?meta.frames+' gif frame'+(meta.frames===1?'':'s')+' preserved':'preview ready'));
    el('scaled-label').textContent='scaled · '+m.w+' × '+m.h;
    applyZoom();
   }else if(m.kind==='error'){activity(false);el('download').disabled=true;message(m.message,true);}
  };
  source.arrayBuffer().then(bytes=>{if(id===task)w.postMessage({action:'load',bytes},[bytes]);}).catch(()=>{if(id===task){activity(false);message('could not read this image',true);}});
 }
 function choices(){
  const m=algorithm.value;
  return m==='xbr'?[2,3,4]:m==='scale2x'?[2,4,8]:[1,2,3,4,5,6,7,8,'factor','size'];
 }
 function syncInputs(initial=false){
  if(!meta)return;
  if(initial){algorithm.value='nearest';dimsAxis='width';el('factor').value=2;el('width').value=meta.w*2;el('height').value=meta.h*2;}
  for(const opt of algorithm.options)opt.disabled=meta.gif&&opt.value!=='nearest';
  const prev=initial?'2':preset.value;
  preset.replaceChildren(...choices().map(x=>new Option(x==='factor'?'custom scale':x==='size'?'custom dimensions':x+'×',String(x))));
  preset.value=choices().map(String).includes(prev)?prev:'2';
  if(initial)format.replaceChildren(...(meta.gif?[new Option('gif · keeps every frame','gif')]:[new Option('png · lossless','png'),new Option('webp · lossless','webp')]));
  el('download').textContent='download '+format.value;
  el('original-label').textContent='original · '+meta.w+' × '+meta.h;
 }
 function get(){
  const param={algorithm:algorithm.value,factor:preset.value==='factor'?Number(el('factor').value):Number(preset.value),mode:preset.value==='size'?'size':'scale',locked:el('lock').checked,snap:el('snap').checked};
  if(param.mode==='size'){
   if(!param.locked||dimsAxis==='width')param.width=Number(el('width').value);
   if(!param.locked||dimsAxis==='height')param.height=Number(el('height').value);
  }
  if(param.mode==='scale'&&(!Number.isFinite(param.factor)||param.factor<=0))throw new Error('enter a positive scale');
  if(param.mode==='size'&&[param.width,param.height].some(x=>x!=null&&(!Number.isInteger(x)||x<=0)))throw new Error('enter whole-number dimensions');
  return geometry(meta.w,meta.h,param);
 }
 function controls(){
  const flexible=!['xbr','scale2x'].includes(algorithm.value);
  el('factor-wrap').hidden=preset.value!=='factor';
  for(const id of ['width-wrap','height-wrap'])el(id).hidden=preset.value!=='size';
  el('lock-label').hidden=preset.value!=='size';
  el('snap-label').hidden=!flexible||preset.value==='size'&&!el('lock').checked;
  el('download').textContent='download '+format.value;
  if(!meta)return;
  let next;try{next=get();dimension(next.w,next.h);}catch(e){el('size').textContent='';message(e.message,true);return;}
  el('size').textContent=meta.w+' × '+meta.h+' → '+next.w+' × '+next.h+' px';
  const warnings=[];
  if(next.uneven&&algorithm.value==='nearest')warnings.push('fractional scaling may make pixels uneven.');
  if(algorithm.value==='xbr')warnings.push('xbr can introduce intermediate colors.');
  if(meta.gif)warnings.push('nearest neighbor preserves gif frame timing and loop settings.');
  const warn=el('warning');warn.hidden=!warnings.length;warn.textContent=warnings.join(' ');
  if(preset.value==='size'&&el('lock').checked)el(dimsAxis==='width'?'height':'width').value=dimsAxis==='width'?next.h:next.w;
 }
 function render(){
  if(!meta)return;
  controls();
  try{
   const next=get();dimension(next.w,next.h);
   pending=next;
   activity(true,0);message('scaling preview…');worker.postMessage({action:'render',ow:next.w,oh:next.h,algorithm:algorithm.value});
  }catch(e){activity(false);el('download').disabled=true;message(e.message,true);}
 }
 function update(){
  if(!meta)return;controls();
  clearTimeout(timer);
  el('download').disabled=true;
  timer=setTimeout(()=>{timer=null;if(running||!worker){stop();start();}else render();},110);
 }
 function applyZoom(){
  if(!meta||mount.hidden)return;
  const sizes=[meta,total||pending];
  for(let i=0;i<2;i++){
   const v=views[i],s=sizes[i];if(!s?.w)continue;
   const fitted=Math.min((v.clientWidth-4)/s.w,(v.clientHeight-4)/s.h,12);const step=zoom??(fitted>=1?Math.floor(fitted):fitted);
   if(step<=0)continue;
   const img=imgs[i],art=img.parentNode;
   img.style.width=Math.max(1,Math.round(s.w*step))+'px';img.style.height=Math.max(1,Math.round(s.h*step))+'px';
   art.style.setProperty('--px-step',step+'px');art.classList.toggle('px-grid',el('grid').checked&&step>=4);
  }
 }
 for(const v of views){
  let drag;
  v.onpointerdown=e=>{if(e.button!==0)return;drag=[e.clientX,e.clientY,v.scrollLeft,v.scrollTop];v.setPointerCapture(e.pointerId);};
  v.onpointermove=e=>{if(!drag)return;v.scrollLeft=drag[2]+drag[0]-e.clientX;v.scrollTop=drag[3]+drag[1]-e.clientY;const target=views[1-views.indexOf(v)];target.scrollLeft=(v.scrollLeft/Math.max(1,v.scrollWidth-v.clientWidth))*(target.scrollWidth-target.clientWidth);target.scrollTop=(v.scrollTop/Math.max(1,v.scrollHeight-v.clientHeight))*(target.scrollHeight-target.clientHeight);};
  v.onpointerup=v.onpointercancel=()=>{drag=null;};
  v.addEventListener('wheel',e=>{if(!active)return;e.preventDefault();zoomBy(e.deltaY<0?1.25:.8);},{passive:false});
 }
 function zoomBy(f){zoom=Math.min(32,Math.max(.125,(zoom??(meta?Math.min((views[0].clientWidth-4)/meta.w,(views[0].clientHeight-4)/meta.h,12):1))*f));applyZoom();}
 el('fit').onclick=()=>{zoom=null;applyZoom();};
 el('actual').onclick=()=>{zoom=1;applyZoom();};
 el('in').onclick=()=>zoomBy(1.25);el('out').onclick=()=>zoomBy(.8);el('grid').onchange=applyZoom;
 window.addEventListener('resize',applyZoom);
 el('browse').onclick=()=>input.click();input.onchange=()=>{open(input.files[0]);input.value='';};
 drop.ondragover=e=>{e.preventDefault();drop.classList.add('drag');};
 drop.ondragleave=()=>drop.classList.remove('drag');
 drop.ondrop=e=>{e.preventDefault();drop.classList.remove('drag');open(e.dataTransfer.files[0]);};
 document.addEventListener('paste',e=>{if(!active||!e.clipboardData)return;const f=[...e.clipboardData.files].find(x=>x.type.startsWith('image/'));if(f){e.preventDefault();open(f);}});
 algorithm.onchange=()=>{syncInputs();update();};
 for(const id of ['preset','lock','snap'])el(id).onchange=update;
 el('factor').oninput=update;
 for(const id of ['width','height'])el(id).oninput=()=>{dimsAxis=id;update();};
 format.onchange=()=>{el('download').textContent='download '+format.value;};
 el('cancel').onclick=()=>{stop();el('download').disabled=true;message('cancelled');};
 el('download').onclick=async()=>{
  if(!result||running)return;
  const type=format.value;
  const id=task;
  try{
   let blob=result;
   if(type==='webp'){
    opExport=new AbortController();activity(true);message('encoding lossless webp…');
    const r=await fetch('/api/pixel-webp',{method:'POST',headers:{'X-Converter':'1','Content-Type':'image/png'},body:result,signal:opExport.signal});
    if(!r.ok)throw new Error(await r.text());
    blob=await r.blob();opExport=null;
   }
   if(id!==task)return;
   const name=source.name.replace(/\.[^.]+$/,'')+'-'+total.w+'x'+total.h+(algorithm.value==='nearest'?'':'-'+algorithm.value)+'.'+type;
   const href=URL.createObjectURL(blob), a=document.createElement('a');a.href=href;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(href),3000);
   recordHistory(name,blob);
   activity(false,100);message('downloaded '+type);
  }catch(e){if(id===task){activity(false);message(e.message,true);}}
 };
 return {select(on){active=on;if(on)requestAnimationFrame(applyZoom);}};
}