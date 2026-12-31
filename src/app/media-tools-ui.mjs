const names = { trim:'video trimmer', clean:'audio cleaner', merge:'video merger', inspect:'media inspector', upscale:'image upscaler' };
const choices = (values) => values.map(v => Array.isArray(v) ? '<option value="'+v[0]+'">'+v[1]+'</option>' : '<option>'+v+'</option>').join('');
const selectField = (id,label,options) => '<label class="field"><span>'+label+'</span><select data-k="'+id+'">'+choices(options)+'</select></label>';
const panels = {
 trim: '<video class="mt-video" controls playsinline preload="metadata" aria-label="source video"></video><p class="hint" data-preview-note></p><div class="mt-track" data-track><div class="mt-selected"></div><input data-k="startRange" aria-label="trim start" type="range" min="0" step="0.001"><input data-k="endRange" aria-label="trim end" type="range" min="0" step="0.001"></div><div class="grid mt-controls"><label class="field"><span>start time</span><input data-k="startText" inputmode="decimal" aria-label="start time"></label><label class="field"><span>end time</span><input data-k="endText" inputmode="decimal" aria-label="end time"></label></div><p class="hint">enter seconds or hh:mm:ss.mmm</p>'+selectField('method','cut precision',[['lossless','lossless (keyframe cut)'],['accurate','frame-accurate (re-encode)']])+'<p class="hint">lossless cuts can begin at the nearest keyframe; choose frame-accurate to cut on the chosen frame.</p>',
 clean: '<div class="mt-preview-row"><label>before<audio controls preload="metadata" aria-label="original audio"></audio></label><label data-after hidden>after<audio controls preload="metadata" aria-label="cleaned audio"></audio></label></div><div class="grid mt-controls">'+selectField('operation','cleanup mode',[['noise','remove background noise'],['vocals','isolate vocals'],['instrumental','extract instrumental']])+selectField('format','output format',['mp3','wav','flac'])+'<label class="field span2" data-strength><span>noise reduction strength <output data-strength-val></output></span><input data-k="strength" type="range" min="0" max="100" step="1"></label></div><p class="hint">vocal separation runs on this computer. listen to the before and after to check the result.</p>',
 merge: '<p class="hint">drag clips to reorder, or use the up and down buttons. mixed clips are fitted to the output without stretching.</p><div class="grid mt-controls">'+selectField('format','output format',['mp4','mkv','mov','webm'])+selectField('resolution','resolution',[['source','match first clip'],[360,'360p'],[480,'480p'],[720,'720p'],[1080,'1080p'],[1440,'1440p'],[2160,'2160p']])+selectField('fps','frame rate',[['source','match first clip'],[24,'24 fps'],[25,'25 fps'],[30,'30 fps'],[50,'50 fps'],[60,'60 fps']])+selectField('quality','quality',['high','balanced','small'])+selectField('method','merge mode',[['auto','lossless when compatible'],['encode','always re-encode']])+'</div>',
 inspect: '<div class="mt-report" aria-label="media report"><div class="section-title"><h2>file report</h2><button class="link-button" type="button" data-copy-report>copy report</button></div><dl data-report></dl></div>',
 upscale: '<div class="grid mt-controls">'+selectField('scale','upscale factor',[[2,'2×'],[4,'4×']])+selectField('format','output format',['png','jpg','webp'])+'<label class="field span2" data-quality hidden><span>image quality <output data-quality-val></output></span><input data-k="quality" type="range" min="1" max="100" step="1"></label></div><div class="mt-comparison" data-comparison><img alt="original image"><div class="mt-result-mask" hidden><img alt="upscaled image"></div><div class="mt-divider" hidden></div></div><label class="field" data-compare-field hidden><span>compare before and after</span><input data-k="split" type="range" aria-label="before and after split" min="0" max="100" value="50"></label><p class="hint" data-comparison-meta>before</p>'
};
const accept = {trim:'video/*,.mkv,.avi', clean:'audio/*,video/*,.flac,.mkv,.avi', merge:'video/*,.mkv,.avi', inspect:'video/*,audio/*,image/*,.mkv,.avi,.flac,.heic,.tiff,.avif', upscale:'image/*,.heic,.tiff,.avif'};
const initial = {
 trim:{start:0,end:0,method:'lossless'}, clean:{operation:'noise',format:'wav',strength:'55'},
 merge:{format:'mp4',resolution:'source',fps:'source',quality:'balanced',method:'auto'}, inspect:{},
 upscale:{scale:'2',format:'png',quality:'90',split:'50'}
};
const actions = {trim:'trim video',clean:'clean audio',merge:'merge videos',inspect:'save report',upscale:'upscale image'};
const types = {trim:'video',merge:'video',upscale:'image'};
const liveStatus = new Set(['uploading','processing']);
const fallbackCopy = text => {
 const field = document.createElement('textarea');
 field.value = text;field.readOnly = true;field.style.cssText='position:fixed;left:-1000px;top:0';
 document.body.append(field);field.select();
 const ok = document.execCommand('copy');field.remove();
 if (!ok) throw new Error('clipboard unavailable');
};
async function copyText(text) {
 if (navigator.clipboard && window.isSecureContext) {
  try { await navigator.clipboard.writeText(text);return; } catch {}
 }
 fallbackCopy(text);
}
export function parseTimestamp(raw) {
 const parts=String(raw).trim().split(':');
 if (parts.length>3 || parts.some((p,i)=>!(i===parts.length-1 ? /^(?:\d+(?:\.\d{1,3})?|\.\d{1,3})$/ : /^\d+$/).test(p))) return NaN;
 if (parts.length>1 && (Number(parts.at(-1))>=60 || (parts.length===3&&Number(parts[1])>=60))) return NaN;
 const seconds=parts.reduce((total,x)=>total*60+Number(x),0);
 return Number.isFinite(seconds)?seconds:NaN;
}
function timestamp(seconds) {
 const ms = Math.max(0,Math.round(Number(seconds||0)*1000));
 const whole = Math.floor(ms/1000);
 return [Math.floor(whole/3600), Math.floor(whole/60)%60,whole%60].map(n=>String(n).padStart(2,'0')).join(':')+'.'+String(ms%1000).padStart(3,'0');
}
export function moveClip(items,from,to) {
 if (!Number.isInteger(from)||!Number.isInteger(to)||from<0||to<0||from>=items.length||to>=items.length||from===to) return items;
 const result=items.slice();result.splice(to,0,result.splice(from,1)[0]);return result;
}
const size = n => !Number.isFinite(n) ? '' : n>=1048576 ? (n/1048576).toFixed(2)+' mb' : (n/1024).toFixed(1)+' kb';
const rootURL = id => '/api/jobs/'+encodeURIComponent(id);
const resultURL = job => rootURL(job.id)+'/file?v='+encodeURIComponent(job.revision);
const make = (name,cls,value) => {const e=document.createElement(name);if(cls)e.className=cls;if(value!=null)e.textContent=value;return e};
function makeButton(label, fn, cls='secondary') {const b=make('button',cls,label);b.type='button';b.onclick=fn;return b;}
function setSource(el,url) {if(el?.getAttribute('src')===url)return; if (url) el.src=url; else el?.removeAttribute('src');}
function stylesheet() {
 if (document.getElementById('mt-styles')) return;
 const style=make('style');style.id='mt-styles';
 style.textContent=[
 '#media-tools [hidden]{display:none!important}',
 '.mt-drop{min-height:110px}.mt-controls{margin-top:14px}.mt-controls+.hint,.mt-video+.hint{margin-top:7px}.mt-controls+.hint+.field{margin-top:14px}',
 '.mt-work{margin-top:18px}.mt-list{padding:0;margin:13px 0 0;list-style:none}.mt-list:empty{display:none}.mt-list li{display:flex;align-items:center;gap:12px;border-top:1px solid var(--line);padding:10px 0}.mt-list li:first-child{border-top:0}.mt-list li[draggable=true]{cursor:grab}.mt-list li.mt-drag-target{box-shadow:0 -2px 0 var(--lime)}.mt-list li.mt-moving{opacity:.55}.mt-file{min-width:0;flex:1}.mt-file strong{display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.mt-file-controls{display:flex;gap:5px;flex-shrink:0}.mt-file-controls button{min-width:35px;min-height:35px;padding:4px 8px}',
 '.mt-video{width:100%;max-height:min(48vh,400px);display:block;background:#0b100d;border-radius:10px}.mt-video:not([src]){display:none}.mt-track{height:36px;margin-top:12px;background:linear-gradient(#2b3731,#2b3731) center/100% 6px no-repeat;position:relative;touch-action:pan-y}.mt-selected{position:absolute;height:6px;top:calc(50% - 3px);background:#88b753;border-radius:5px}.mt-track input{appearance:none;position:absolute;inset:0;width:100%;height:100%;margin:0;background:transparent;pointer-events:none;touch-action:none}.mt-track input::-webkit-slider-thumb{appearance:none;pointer-events:auto;background:var(--lime);border:2px solid #222b16;width:20px;height:24px;border-radius:5px;cursor:ew-resize}.mt-track input::-moz-range-thumb{pointer-events:auto;background:var(--lime);border:2px solid #222b16;width:20px;height:24px;border-radius:5px;cursor:ew-resize}.mt-track input:focus-visible{z-index:3}',
 '.mt-preview-row{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,210px),1fr));gap:12px}.mt-preview-row label{color:var(--muted);font-size:13px}.mt-preview-row audio{display:block;width:100%;max-width:100%;margin-top:5px}',
 '.mt-report dl{margin:0}.mt-report dl>div{display:grid;grid-template-columns:minmax(80px,1fr) minmax(0,2fr) auto;gap:10px;align-items:start;padding:9px 0;border-top:1px solid var(--line)}.mt-report dt{color:var(--muted);overflow-wrap:anywhere}.mt-report dd{margin:0;overflow-wrap:anywhere}.mt-report button{min-height:28px}',
 '.mt-comparison{position:relative;display:grid;place-items:center;overflow:hidden;background:#0b100d;border-radius:10px;margin:14px auto 8px;max-width:100%;max-height:min(45vh,380px);line-height:0;isolation:isolate}.mt-comparison:not([data-ready]){display:none}.mt-comparison img{display:block;max-width:100%;width:100%;height:100%;object-fit:contain;max-height:min(45vh,380px)}.mt-result-mask,.mt-divider{position:absolute;inset:0;pointer-events:none}.mt-result-mask{clip-path:inset(0 0 0 var(--split,50%))}.mt-divider{left:var(--split,50%);right:auto;width:2px;background:var(--lime);box-shadow:0 0 6px #000}.mt-divider:after{content:"";position:absolute;top:50%;left:50%;width:14px;height:14px;transform:translate(-50%,-50%);border-radius:100%;background:var(--lime);box-shadow:0 0 0 2px #202921}.mt-status{margin-top:12px}.mt-status:empty{display:none}.mt-result{text-decoration:none}.mt-comparison+.field .hint{display:block}',
 '@media(max-width:500px){.mt-file-controls{gap:4px}.mt-file-controls button{min-height:42px;width:40px;padding:3px}}'
 ].join('');
 document.head.append(style);
}
async function request(path,{method='GET',body}={}) {
 const response = await fetch(path,{method,headers:method==='GET'?{}:{'X-Converter':'1',...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined});
 let data;
 try {data=await response.json();} catch {throw new Error('the local app returned an invalid response');}
 if (!response.ok) throw new Error(data.error||'the local request failed');
 return data;
}
export function initMediaTools({mount,recordHistory=()=>{},saveOutput}={}) {
 if (!mount) throw new Error('media tools mount is missing');
 stylesheet();
 const sessions=new Map(Object.keys(names).map(mode=>[mode,{mode,settings:{...initial[mode]},files:[],status:'',error:'',working:false,job:null,result:null,revision:0}]));
 let view=null;
 function select(mode) {
  if(view) for(const element of view.root.querySelectorAll('video,audio')) {element.pause();element.removeAttribute('src');element.load();}
  mount.hidden=!sessions.has(mode);
  if (mount.hidden) {view=null;mount.replaceChildren();return;}
  const s=sessions.get(mode),root=make('section','section');
  root.setAttribute('aria-label',names[mode]);
  root.innerHTML='<div class="drop mt-drop"><input type="file" tabindex="-1" aria-hidden="true"><strong data-drop-prompt></strong><button type="button" data-browse></button><span class="hint">processed locally on this pc</span></div><ul class="mt-list" aria-label="selected files"></ul><div class="mt-work" hidden>'+panels[mode]+'</div><div class="actions"><button type="button" class="primary" data-run></button><button type="button" class="danger" data-cancel hidden>cancel</button><a class="secondary mt-result" data-save hidden>save output</a></div><p class="mt-status status" role="status"></p><div class="progress download-progress" role="progressbar" aria-label="media job progress" hidden><span></span></div>';
  mount.replaceChildren(root);
  view={s,root,dragItem:null};
  const v=view, q=(selector)=>root.querySelector(selector);
  v.q=q;v.field=key=>q('[data-k="'+key+'"]');v.work=q('.mt-work');v.status=q('.mt-status');v.progress=q('[role=progressbar]');
  v.media=root.querySelector('video,audio');
  const picker=q('[type=file]'), drop=q('.mt-drop');
  picker.multiple=mode==='merge';picker.accept=accept[mode];
  q('[data-drop-prompt]').textContent=mode==='merge'?'drop video clips here':'drop a file here';
  q('[data-browse]').textContent=mode==='merge'?'browse clips':'browse files';
  q('[data-browse]').onclick=()=>picker.click();
  picker.onchange=()=>{addFiles(s,[...picker.files]);picker.value='';};
  for(const name of ['dragenter','dragover']) drop.addEventListener(name,e=>{if(!e.dataTransfer.types.includes('Files'))return;e.preventDefault();drop.classList.add('drag');});
  for(const name of ['dragleave','drop']) drop.addEventListener(name,e=>{e.preventDefault();drop.classList.remove('drag');});
  drop.addEventListener('drop',e=>addFiles(s,[...e.dataTransfer.files]));
  q('[data-run]').textContent=actions[mode];q('[data-run]').onclick=()=>run(s);
  q('[data-cancel]').onclick=()=>cancel(s);
  for(const el of root.querySelectorAll('[data-k]')) {
   const key=el.dataset.k;if(!(key in s.settings))continue;el.value=String(s.settings[key]);
   el.addEventListener('input',()=>{
    s.settings[key]=el.value;
    if (mode==='clean') {q('[data-strength]').hidden=s.settings.operation!=='noise';q('[data-strength-val]').textContent=s.settings.strength+'%';}
    if (mode==='upscale') updateImage(v);
   });
  }
  if(mode==='trim')configureTrim(v);
  if(mode==='inspect')q('[data-copy-report]').onclick=()=>copyNotice(q('[data-copy-report]'),s.files[0]?.job?.report?.text||'');
  if(mode==='clean') {
   q('[data-strength]').hidden=s.settings.operation!=='noise';
   q('[data-strength-val]').textContent=s.settings.strength+'%';
   const players=[...root.querySelectorAll('audio')];
   for(const p of players)p.addEventListener('play',()=>{
    const other=players.find(a=>a!==p);
    if(!other.paused) {if(Number.isFinite(p.duration))p.currentTime=Math.min(other.currentTime,p.duration);other.pause();}
   });
  }
  updateFiles(s,true);
 }
 function visible(s) {return view?.s===s ? view : null;}
 async function copyNotice(button,text) {
  const prior=button.dataset.copyLabel||button.textContent;
  button.dataset.copyLabel=prior;
  try {await copyText(String(text));button.textContent='copied';}catch {button.textContent='could not copy';}
  clearTimeout(button._resetCopy);button._resetCopy=setTimeout(()=>{button.textContent=prior;},1100);
 }
 function discard(entry) {if(entry.xhr)entry.xhr.abort();URL.revokeObjectURL(entry.url);}
 function invalidate(s) {s.result=null;s.error='';s.status='';}
 function addFiles(s,files) {
  if (s.working||!files.length) return;
  if(s.mode!=='merge') {for(const previous of s.files)discard(previous);s.files=[];files=files.slice(0,1);}
  if(s.files.length+files.length>16) {s.error='choose at most 16 clips';updateStatus(s);return;}
  invalidate(s);
  const added=files.map(file=>({file,url:URL.createObjectURL(file),stage:'uploading',progress:0,xhr:null,job:null,error:''}));
  s.files.push(...added);
  updateFiles(s,true);
  for(const entry of added) upload(s,entry);
 }
 function upload(s,entry) {
  const xhr=new XMLHttpRequest();entry.xhr=xhr;
  xhr.open('POST','/api/jobs');xhr.setRequestHeader('X-Converter','1');xhr.setRequestHeader('X-Filename',encodeURIComponent(entry.file.name));
  xhr.upload.onprogress=e=>{
   if(e.lengthComputable){entry.progress=100*e.loaded/e.total;if(entry.progress>=100)entry.stage='reading media';updateStatus(s);}
  };
  function fail(message){entry.error=message;entry.stage='error';entry.xhr=null;updateFiles(s);}
  xhr.onerror=()=>fail('upload failed. check that the local app is running.');
  xhr.onabort=()=>{entry.stage='cancelled';entry.xhr=null;updateFiles(s);};
  xhr.onload=()=>{
   entry.xhr=null;
   if(!s.files.includes(entry))return;
   let data;
   try{data=JSON.parse(xhr.responseText);}catch{fail('the local app returned an invalid response');return;}
   if(xhr.status!==201||!data.id){fail(data.error||'upload failed');return;}
   if(types[s.mode]&&types[s.mode]!==data.kind){fail('choose a '+types[s.mode]+' file');return;}
   entry.job=data;entry.stage='ready';
   if(s.mode==='trim'){s.settings.start=0;s.settings.end=Math.floor(data.duration*1000)/1000;}
   updateFiles(s,true);
  };
  xhr.send(entry.file);
 }
 function reOrder(s,from,to) {
  if(s.working)return;
  s.files=moveClip(s.files,from,to);invalidate(s);updateFiles(s);
 }
 function updateFiles(s,updatePreview=false) {
  const v=visible(s);if(!v)return;
  const list=v.q('.mt-list');list.replaceChildren();
  s.files.forEach((entry,index)=>{
   const li=make('li'),main=make('div','mt-file'),name=make('strong',null,entry.file.name),info=make('div','hint'),controls=make('div','mt-file-controls');
   name.title=entry.file.name;info.textContent=[size(entry.file.size),entry.error||entry.stage].filter(Boolean).join(' · ');
   if(entry.error)info.style.color='var(--red)';
   main.append(name,info);
   if(s.mode==='merge'){
    li.draggable=!s.working;
    li.ondragstart=e=>{if(s.working){e.preventDefault();return;}v.dragItem=entry;e.dataTransfer.setData('text/plain',String(index+1));e.dataTransfer.effectAllowed='move';li.classList.add('mt-moving');};
    li.ondragover=e=>{if(!v.dragItem||v.dragItem===entry)return;e.preventDefault();e.dataTransfer.dropEffect='move';li.classList.add('mt-drag-target');};
    li.ondragleave=()=>li.classList.remove('mt-drag-target');
    li.ondragend=()=>{v.dragItem=null;list.querySelectorAll('.mt-moving,.mt-drag-target').forEach(el=>el.classList.remove('mt-moving','mt-drag-target'));};
    li.ondrop=e=>{if(!v.dragItem)return;e.preventDefault();e.stopPropagation();const from=s.files.indexOf(v.dragItem);v.dragItem=null;reOrder(s,from,index);};
    for (const [label,step,icon] of [['move up',-1,'↑'],['move down',1,'↓']]){
     const b=makeButton(icon,()=>{reOrder(s,index,index+step);list.children[index+step]?.querySelector('[data-move="'+step+'"]')?.focus();});
     b.dataset.move=step;b.title=label;b.setAttribute('aria-label',label+': '+entry.file.name);b.disabled=s.working||index+step<0||index+step>=s.files.length;controls.append(b);
    }
   }
   const remove=makeButton('×',()=>{s.files=s.files.filter(f=>f!==entry);discard(entry);invalidate(s);updateFiles(s,true);});
   remove.title='remove file';remove.setAttribute('aria-label','remove '+entry.file.name);remove.disabled=s.working;controls.append(remove);
   li.append(main,controls);list.append(li);
  });
  const primary=s.files[0],job=primary?.job;
  v.work.hidden=!job;
  if(updatePreview&&job){
   if(s.mode==='inspect')renderReport(v,job.report);
   if(s.mode==='upscale')updateImage(v);
   if(s.mode==='trim') {v.syncRange?.();sourceFor(v,primary);}
   if(s.mode==='clean') sourceFor(v,primary);
  }
  if(s.mode==='upscale')updateImage(v);
  if(s.mode==='clean') {
   const holder=v.q('[data-after]');holder.hidden=!s.result;
   setSource(holder.querySelector('audio'),s.result?resultURL(s.result):null);
  }
  updateStatus(s);
 }
 function sourceFor(v,entry) {
  const el=v.media;if(!el||v.previewEntry===entry)return;
  v.previewEntry=entry;
  const preview=rootURL(entry.job.id)+'/preview?kind='+(v.s.mode==='trim'?'video':'audio');
  el.onerror=()=>{
   if(el.getAttribute('src')!==preview){setSource(el,preview);return;}
   const note=v.q('[data-preview-note]');if(note)note.textContent='preview unavailable for this file. timestamps can still be entered below.';
  };
  const note=v.q('[data-preview-note]');if(note)note.textContent='';
  setSource(el,entry.url);
 }
 function configureTrim(v) {
  const {s,field,q}=v, start=field('startRange'),end=field('endRange');
  v.syncRange=()=>{
   const limit=s.files[0]?.job?.duration||0;
   start.max=end.max=String(limit);
   start.value=String(s.settings.start);end.value=String(s.settings.end);
   field('startText').value=timestamp(s.settings.start);field('endText').value=timestamp(s.settings.end);
   const area=q('.mt-selected');
   area.style.left=(limit?100*s.settings.start/limit:0)+'%';area.style.right=(limit?100*(1-s.settings.end/limit):0)+'%';
   const stackStart=Number(end.value)>limit*.9;start.style.zIndex=stackStart?'2':'';end.style.zIndex=stackStart?'1':'2';
  };
  const setTime=(key,n,seek=true)=>{
   const limit=s.files[0]?.job?.duration||0;
   if(!Number.isFinite(n)||n<0||n>limit+.00001||(key==='end'?n<=s.settings.start:n>=s.settings.end)){
    s.error='enter a valid time within the video, with start before end';updateStatus(s);return false;
   }
   s.settings[key]=Math.min(n,limit);s.error='';v.syncRange();updateStatus(s);
   if (seek&&Number.isFinite(v.media.duration)) {v.media.pause();v.media.currentTime=Math.min(n,v.media.duration);}
   return true;
  };
  for (const [key,element] of [['start',start],['end',end]]) {
   element.addEventListener('input',()=>{
    const limit=s.files[0]?.job?.duration||0;
    const min=key==='end'?Math.min(limit,s.settings.start+.001):0;
    const max=key==='start'?Math.max(0,s.settings.end-.001):limit;
    setTime(key,Math.max(min,Math.min(max,Number(element.value))));
   });
   const input=field(key+'Text');
   input.addEventListener('change',()=>setTime(key,parseTimestamp(input.value)));
   input.addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();setTime(key,parseTimestamp(input.value));}});
  }
  q('[data-track]').addEventListener('pointerdown',e=>{
   if(e.target===start||e.target===end||s.working)return;
   const box=q('[data-track]').getBoundingClientRect(),n=(e.clientX-box.left)/box.width*(s.files[0]?.job?.duration||0);
   setTime(Math.abs(n-s.settings.start)<=Math.abs(n-s.settings.end)?'start':'end',Math.round(n*1000)/1000);
  });
 }
 function renderReport(v,report) {
  const dl=v.q('[data-report]');dl.replaceChildren();
  if(!report?.rows?.length){dl.append(make('p','hint','no report available'));return;}
  for(const {label,value} of report.rows) {
   const row=make('div');const b=makeButton('copy',()=>copyNotice(b,value),'link-button');
   b.setAttribute('aria-label','copy '+label);
   row.append(make('dt',null,label),make('dd',null,value),b);dl.append(row);
  }
 }
 function updateImage(v) {
  const {s,q}=v, comparison=q('[data-comparison]'), [before,after]=comparison.querySelectorAll('img');
  const entry=s.files[0]; const mask=q('.mt-result-mask'), divider=q('.mt-divider');
  q('[data-quality]').hidden=s.settings.format==='png';q('[data-quality-val]').textContent=s.settings.quality+'%';
  comparison.style.setProperty('--split',s.settings.split+'%');
  if(!entry?.job){comparison.removeAttribute('data-ready');return;}
  if(v.previewEntry!==entry) {
   v.previewEntry=entry;
   before.onload=()=>comparison.setAttribute('data-ready','');
   before.onerror=()=>{const preview=rootURL(entry.job.id)+'/preview?kind=image';if(before.getAttribute('src')!==preview)setSource(before,preview);};
   setSource(before,entry.url);
  }
  const hasResult=!!s.result;
  mask.hidden=divider.hidden=q('[data-compare-field]').hidden=!hasResult;
  setSource(after,hasResult?resultURL(s.result):null);
  q('[data-comparison-meta]').textContent=hasResult?'before / after · '+size(s.result.outputSize):'before';
 }
 function updateStatus(s) {
  const v=visible(s);if(!v)return;
  const {q,status,progress}=v;
  const uploading=s.files.filter(e=>!!e.xhr);
  const p=s.working?s.job?.progress:uploading.length&&uploading.every(e=>e.stage!=='reading media') ? uploading.reduce((a,e)=>a+e.progress,0)/uploading.length : null;
  const inFlight=s.working||uploading.length>0;
  let message=s.error||s.status;
  if(!message&&uploading.length)message=uploading.some(e=>e.stage==='reading media')?'reading media…':'uploading files…';
  if(!message&&!inFlight)message=s.files.find(e=>e.error)?.error||'';
  if(inFlight&&Number.isFinite(p))message+=' '+Math.round(p)+'%';
  status.className='mt-status status'+(s.error?' error':s.result?' done':'');
  status.textContent=message;
  progress.hidden=!inFlight;progress.classList.toggle('indeterminate',inFlight&&!Number.isFinite(p));
  if (Number.isFinite(p)){progress.setAttribute('aria-valuemin','0');progress.setAttribute('aria-valuemax','100');progress.setAttribute('aria-valuenow',String(Math.round(p)));}else progress.removeAttribute('aria-valuenow');
  progress.firstElementChild.style.width=Number.isFinite(p)?p+'%':'';
  q('[data-cancel]').hidden=!inFlight;
  const enough=s.files.length>=(s.mode==='merge'?2:1);
  const validDuration=s.mode!=='trim'||s.files[0]?.job?.duration>0;
  q('[data-run]').disabled=inFlight||!enough||!validDuration||!s.files.every(e=>e.job&&e.stage==='ready');
  q('[data-save]').hidden=!s.result||!!s.working;
  if(s.result){const link=q('[data-save]');link.href=resultURL(s.result);link.download=s.result.outputName;link.onclick=saveOutput?e=>saveOutput(e,s.result.id,status):null;}
  q('[data-browse]').disabled=s.working;
  for(const field of v.work.querySelectorAll('input,select')) if(field.dataset.k!=='split')field.disabled=s.working;
 }
 async function cancel(s) {
  for(const e of s.files) if(e.xhr)e.xhr.abort();
  if(s.working&&s.job?.id){
   try {await request(rootURL(s.job.id)+'/cancel',{method:'POST'});s.status='cancelling…';}
   catch(e){s.error=e.message;}
  }
  updateStatus(s);
 }
 async function run(s) {
  s.error='';
  if(s.working||!s.files[0]?.job)return;
  if(s.mode==='trim'){
   const v=visible(s),start=v?parseTimestamp(v.field('startText').value):s.settings.start,end=v?parseTimestamp(v.field('endText').value):s.settings.end;
   if(!(start>=0&&end>start&&end<=s.files[0].job.duration+.00001)){
    s.error='enter a valid time within the video, with start before end';updateStatus(s);return;
   }
   s.settings.start=start;s.settings.end=end;
  }
  s.result=null;s.working=true;s.status='starting…';
  s.job={id:s.files[0].job.id,progress:null};updateFiles(s);
  const settings={mode:s.mode,...s.settings};
  delete settings.split;
  if(s.mode==='merge')settings.ids=s.files.map(x=>x.job.id);
  const url=rootURL(s.job.id);
  try {
   s.job=await request(url+'/run',{method:'POST',body:settings});
   while (liveStatus.has(s.job.state)){
    s.status=s.job.stage||'processing…';updateStatus(s);
    await new Promise(resolve=>setTimeout(resolve,450));s.job=await request(url);
   }
   if(s.job.state==='done'){
    s.result={...s.job,revision:++s.revision};
    s.status=['complete',s.job.method,s.job.encoder,size(s.job.outputSize)].filter(Boolean).join(' · ');
    recordHistory(s.job);
   } else if(s.job.state==='cancelled')s.status='cancelled';
   else throw new Error(s.job.error||'processing could not finish');
  }catch(e){s.status='';s.error=e.message||'lost connection to the local app';}
  finally {s.working=false;updateFiles(s,true);}
 }
 return {select};
}
