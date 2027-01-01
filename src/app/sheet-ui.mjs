import {contentBox,cutBox,gridBoxes,hiddenIn,readingOrder,sheetNames,splitBox,spriteNames} from '/sheet/core.mjs';

const paths={
 select:'<path d="m5 3 14 8-6 2-2 6z"/>',
 hand:'<path d="M8 12V5.5a1.5 1.5 0 0 1 3 0V11m0-1V4.5a1.5 1.5 0 0 1 3 0V11m0-4.5a1.5 1.5 0 0 1 3 0V14a7 7 0 0 1-7 7c-3 0-4.5-1.5-6-4l-1.8-3.2a1.5 1.5 0 0 1 2.5-1.6L8 14.5"/>',
 draw:'<path d="M4 8V5a1 1 0 0 1 1-1h3m8 0h3a1 1 0 0 1 1 1v3M8 20H5a1 1 0 0 1-1-1v-3M18 14v8m-4-4h8"/>',
 knife:'<path d="M12 2v3m0 3v3m0 3v3m0 3v2"/><rect x="3" y="6" width="5" height="12" rx="1"/><rect x="16" y="6" width="5" height="12" rx="1"/>',
 undo:'<path d="M9 14 4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/>',redo:'<path d="m15 14 5-5-5-5"/><path d="M20 9H10a6 6 0 0 0 0 12h3"/>',
 plus:'<path d="M12 5v14M5 12h14"/>',minus:'<path d="M5 12h14"/>',close:'<path d="M6 6l12 12M18 6 6 18"/>',
 fit:'<path d="M8 3H5a2 2 0 0 0-2 2v3m13-5h3a2 2 0 0 1 2 2v3M8 21H5a2 2 0 0 1-2-2v-3m13 5h3a2 2 0 0 0 2-2v-3"/>',
 pick:'<path d="m13 6 5 5M4 20l1-4 8.5-8.5 3 3L8 19zM14.5 4.5a2.1 2.1 0 0 1 3 0l2 2a2.1 2.1 0 0 1 0 3L18 11l-5-5z"/>'
};
const icon=name=>'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+paths[name]+'</svg>';
const plural=(n,word)=>n.toLocaleString('en')+' '+word+(n===1?'':word==='box'?'es':'s');
const hex=c=>'#'+[c&255,c>>>8&255,c>>>16&255].map(v=>v.toString(16).padStart(2,'0')).join('');
const freshOptions=()=>({find:'auto',page:null,cells:null,gap:'auto',tolerance:3,holes:'auto',grid:{by:'size',width:32,height:32,columns:4,rows:4,margin:0,spacing:0}});
const checker='repeating-conic-gradient(#2b3731 0 25%,#1a231e 0 50%) 0 0/16px 16px';

const css=`
#layout:has(#sheet-tool:not([hidden]) .sh-work:not([hidden])) main{max-width:none;padding:32px clamp(18px,2.5vw,40px)}
#layout:has(#sheet-tool:not([hidden]) .sh-work:not([hidden])) .content{grid-template-columns:minmax(0,1fr)}
#layout:has(#sheet-tool:not([hidden]) .sh-work:not([hidden])) .history{display:none}
@media(min-width:1000px){#layout:has(#sheet-tool:not([hidden]) .sh-work:not([hidden])) .hero{grid-template-columns:minmax(0,1fr) 300px;margin-bottom:18px}#layout:has(#sheet-tool:not([hidden]) .sh-work:not([hidden])) .hero h1{font-size:clamp(2rem,4vw,2.9rem)}}
@media(min-width:701px) and (max-width:900px){#layout:has(#sheet-tool:not([hidden])) .hero{grid-template-columns:minmax(0,1fr)}}
#sheet-tool [hidden]{display:none!important}#sheet-tool svg{width:17px;height:17px;display:block}
.sh-bar{display:flex;align-items:center;gap:10px;margin-bottom:12px}.sh-bar .secondary{padding:8px 13px;font-size:14px;flex:none}
.sh-tabs{list-style:none;display:flex;gap:6px;margin:0;padding:2px;overflow:auto hidden;flex:1;min-width:0;scrollbar-width:thin}
.sh-tabs li{display:flex;align-items:center;flex:none;border:1px solid var(--line);border-radius:9px;background:var(--panel);transition:border-color .2s var(--ease),background .2s var(--ease)}
.sh-tabs li:hover{border-color:#64796d}.sh-tabs li.on{border-color:var(--lime);background:#25331c}
.sh-tabs button{background:none;border:0;color:#d7e0da;padding:7px 4px 7px 11px;font-size:14px;font-weight:600;display:flex;gap:8px;max-width:230px}.sh-tabs button span:first-child{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.sh-tabs .sh-count{color:var(--muted);font-variant-numeric:tabular-nums;font-weight:500}.sh-tabs li.on .sh-count{color:var(--lime)}.sh-tabs .bad{color:var(--red)!important}
.sh-tabs button.sh-x{padding:7px 9px 7px 5px;color:#84988c}.sh-tabs button.sh-x:hover{color:var(--red)}#sheet-tool .sh-x svg{width:13px;height:13px}
.sh-editor{display:grid;grid-template-columns:minmax(0,1fr) 288px;height:clamp(440px,calc(100vh - 292px),1000px);border:1px solid var(--line);border-radius:14px;overflow:hidden;background:var(--panel)}
.sh-stage{position:relative;overflow:hidden;background:#0b100d;min-width:0;touch-action:none}.sh-stage canvas{position:absolute;inset:0;width:100%;height:100%;display:block;outline-offset:-3px!important}
.sh-stage.over{box-shadow:inset 0 0 0 2px var(--lime)}.sh-stage.over canvas{opacity:.5}.sh-stage canvas{transition:opacity .25s var(--ease)}.sh-stage.busy canvas{opacity:.45}
.sh-group{position:absolute;display:flex;align-items:center;gap:2px;background:#151c18f2;border:1px solid var(--line);border-radius:10px;padding:3px}
.sh-tools{left:10px;top:10px}.sh-zoom{left:10px;bottom:10px}.sh-view{right:10px;top:10px}
.sh-icon{display:inline-grid;place-items:center;width:34px;height:34px;padding:0;border-radius:8px;border:0;background:transparent;color:#bccac1;transition:background .15s,color .15s}
.sh-icon:hover:not(:disabled){background:#28332d;color:#fff}.sh-icon:disabled{opacity:.35;cursor:not-allowed}.sh-icon[aria-pressed=true]{background:var(--lime);color:#192111}
.sh-sep{width:1px;height:20px;background:var(--line);margin:0 4px}.sh-zoom output{min-width:50px;text-align:center;font-size:12px;color:var(--muted);font-variant-numeric:tabular-nums}
.sh-seg{display:flex;background:#0b100d;border:1px solid #3a4a42;border-radius:9px;padding:3px;gap:2px}.sh-view .sh-seg,.sh-view.sh-group{border-radius:10px}
.sh-seg button,.sh-view button{flex:1;border:0;background:none;color:#bccac1;border-radius:7px;padding:7px 9px;font-size:13px;font-weight:650;white-space:nowrap;transition:background .2s var(--ease),color .2s var(--ease)}
.sh-seg button:hover,.sh-view button:hover{color:#fff}:is(.sh-seg,.sh-view) button[aria-pressed=true]{background:#28332d;color:var(--lime)}
.sh-pick{left:50%;bottom:10px;width:max-content;max-width:calc(100% - 20px);padding:4px 5px 4px 13px;gap:4px;flex-wrap:wrap;border-color:#4d6156;box-shadow:0 12px 30px #0007;transform:translate(-50%,0);transition:transform .28s var(--ease),opacity .2s var(--ease)}
.sh-pick.away{transform:translate(-50%,14px);opacity:0;pointer-events:none;visibility:hidden;transition:transform .28s var(--ease),opacity .2s var(--ease),visibility 0s .28s}
.sh-pick strong{font-size:13px;margin-right:6px;font-variant-numeric:tabular-nums}.sh-pick button{border:0;background:none;color:#d7e0da;border-radius:7px;padding:7px 10px;font-size:13px;font-weight:650;transition:background .15s,color .15s}.sh-pick button:hover:not(:disabled){background:#28332d;color:var(--lime)}.sh-pick button:disabled{opacity:.4;cursor:not-allowed}
.sh-note{position:absolute;left:10px;top:60px;max-width:min(380px,calc(100% - 20px));background:#151c18f2;border:1px solid var(--line);border-radius:10px;padding:8px 11px;font-size:13px;color:#d7e0da;pointer-events:none;transition:opacity .25s var(--ease)}.sh-note:empty{opacity:0}.sh-note.error-text{border-color:#63414a}
.sh-side{display:flex;flex-direction:column;min-height:0;border-left:1px solid var(--line)}.sh-scroll{overflow:auto;padding:16px;flex:1;min-height:0}
.sh-side h3{font-size:13px;margin:0 0 7px;font-weight:700;color:#d7e0da;display:flex;justify-content:space-between;align-items:baseline;gap:8px}.sh-side h3 .link-button{font-size:12px}.sh-block{margin-bottom:19px}.sh-block .hint{margin-top:7px;font-size:12.5px}
.sh-chips{display:flex;flex-wrap:wrap;gap:6px}.sh-chip{display:flex;align-items:center;gap:7px;border:1px solid #3a4a42;border-radius:8px;background:#0b100d;padding:4px 5px 4px 6px;font:12px ui-monospace,Consolas,monospace;color:#d7e0da}
.sh-chip i{width:17px;height:17px;border-radius:4px;box-shadow:inset 0 0 0 1px #fff3}.sh-chip button{border:0;background:none;color:#84988c;padding:2px}.sh-chip button:hover{color:var(--red)}#sheet-tool .sh-chip svg{width:12px;height:12px}
.sh-add{display:inline-flex;align-items:center;gap:6px;border:1px dashed #52665b;border-radius:8px;background:none;color:#bccac1;font-size:12px;font-weight:650;padding:5px 9px;transition:color .2s var(--ease),border-color .2s var(--ease)}.sh-add:hover,.sh-add[aria-pressed=true]{color:var(--lime);border-color:var(--lime)}#sheet-tool .sh-add svg{width:14px;height:14px}
.sh-lab{font-size:12px;color:var(--muted);margin:9px 0 5px}.sh-lab:first-of-type{margin-top:0}
.sh-side input[type=range]{width:100%;accent-color:var(--lime);margin:0;display:block}.sh-side output{color:var(--lime);font-weight:600;font-variant-numeric:tabular-nums}
.sh-num{display:grid;grid-template-columns:1fr 1fr;gap:9px;margin-top:10px}.sh-num label{font-size:12px;color:var(--muted);display:grid;gap:4px}.sh-num input{width:100%;background:#0b100d;border:1px solid #3a4a42;border-radius:8px;color:#f2f7f3;padding:8px 10px;transition:border-color .2s var(--ease)}.sh-num input:hover{border-color:#64796d}.sh-num input[aria-invalid=true]{border-color:var(--red)}
.sh-left{display:grid;gap:6px}.sh-left div{display:flex;justify-content:space-between;gap:10px;font-size:13px;color:#d7e0da}
.sh-switch{display:flex;align-items:center;justify-content:space-between;gap:12px;font-size:13px;font-weight:700;color:#d7e0da}
.sh-one{display:flex;gap:12px;align-items:center}.sh-one canvas{width:92px;height:92px;border-radius:9px;background:${checker};flex:none;image-rendering:pixelated}.sh-one div{min-width:0}.sh-one strong{display:block;font-size:13px;overflow-wrap:anywhere}
.sh-save{border-top:1px solid var(--line);padding:14px 16px;display:grid;gap:9px}.sh-save .primary,.sh-save .secondary{width:100%}.sh-save progress{width:100%;height:8px;accent-color:var(--lime)}.sh-save p{font-size:13px}.sh-save p:empty{display:none}
#sheet-tool .drop strong{display:block}.sh-error{margin-top:12px}.sh-error:empty{display:none}
@media(max-width:1500px){.sh-pick{bottom:62px}}
@media(max-width:1000px){.sh-editor{grid-template-columns:minmax(0,1fr) 262px}}
@media(max-width:900px){.sh-editor{display:block;height:auto}.sh-stage{height:clamp(360px,62vh,620px)}.sh-side{border-left:0;border-top:1px solid var(--line)}.sh-scroll{overflow:visible}}
@media(max-width:480px){.sh-view{top:58px}.sh-note{top:108px}.sh-bar{flex-wrap:wrap}.sh-tabs{order:3;flex-basis:100%}}
`;
const markup=`
<section class="section sh-start"><div class="section-title"><h2>spritesheet cutter</h2><span class="hint">runs locally</span></div>
 <div class="drop" tabindex="0" role="button" aria-label="drop, paste or choose spritesheets"><input type="file" multiple accept=".png,.webp,.gif,.bmp,.jpg,.jpeg" hidden><strong>drop or paste your spritesheets</strong><p><button type="button" data-do="browse">browse files</button></p><span class="hint">png, webp, gif, bmp or jpg. one or many at once</span></div><p class="notice error-text sh-error" role="alert"></p></section>
<div class="sh-work" hidden>
 <div class="sh-bar"><ul class="sh-tabs" data-files aria-label="spritesheets"></ul><button type="button" class="secondary" data-do="browse">add sheets</button></div>
 <div class="sh-editor">
  <div class="sh-stage"><canvas tabindex="0" aria-label="spritesheet with a box around each sprite"></canvas>
   <div class="sh-group sh-tools" role="toolbar" aria-label="editing tools">${[['select','select and move (v)'],['hand','move the view (h)'],['draw','draw a box (d)'],['knife','cut a box in two (k)']].map(([k,t])=>`<button type="button" class="sh-icon" data-tool-pick="${k}" aria-pressed="false" aria-label="${t}" title="${t}">${icon(k)}</button>`).join('')}<span class="sh-sep"></span><button type="button" class="sh-icon" data-do="undo" aria-label="undo" title="undo (ctrl+z)">${icon('undo')}</button><button type="button" class="sh-icon" data-do="redo" aria-label="redo" title="redo (ctrl+y)">${icon('redo')}</button></div>
   <div class="sh-group sh-view" role="group" aria-label="view"><button type="button" data-view="sheet" aria-pressed="true">sheet</button><button type="button" data-view="cut" aria-pressed="false">cut out</button></div>
   <p class="sh-note" role="status"></p>
   <div class="sh-group sh-zoom"><button type="button" class="sh-icon" data-do="out" aria-label="zoom out" title="zoom out">${icon('minus')}</button><output>100%</output><button type="button" class="sh-icon" data-do="in" aria-label="zoom in" title="zoom in">${icon('plus')}</button><button type="button" class="sh-icon" data-do="fit" aria-label="show the whole sheet" title="show the whole sheet (f)">${icon('fit')}</button></div>
   <div class="sh-group sh-pick away" role="toolbar" aria-label="selected boxes"><strong></strong><button type="button" data-do="merge" title="merge into one box (m)">merge</button><button type="button" data-do="split" title="one box for each separate drawing (s)">split</button><button type="button" data-do="tighten" title="shrink the box to the drawing (t)">tighten</button><button type="button" data-do="toggle"></button><button type="button" data-do="save-one">save png</button><button type="button" data-do="delete" title="delete">delete</button></div>
  </div>
  <div class="sh-side"><div class="sh-scroll">
   <div class="sh-block sh-one"><canvas width="92" height="92"></canvas><div><strong></strong><span class="hint"></span></div></div>
   <div class="sh-block"><h3>how to find sprites</h3><div class="sh-seg" role="group" aria-label="how to find sprites"><button type="button" data-find="auto">automatic</button><button type="button" data-find="drawings">drawings</button><button type="button" data-find="grid">grid</button></div><p class="hint" data-k="find-hint"></p>
    <div data-k="grid" hidden><div class="sh-seg" role="group" aria-label="grid by" style="margin-top:10px"><button type="button" data-by="size">cell size</button><button type="button" data-by="count">columns and rows</button></div><div class="sh-num">${[['width','cell width'],['height','cell height'],['columns','columns'],['rows','rows'],['margin','margin'],['spacing','spacing']].map(([k,t])=>`<label>${t}<input type="number" data-grid="${k}" min="${k==='margin'||k==='spacing'?0:1}" step="1" inputmode="numeric"></label>`).join('')}</div></div></div>
   <div class="sh-block" data-k="join"><h3><label for="sh-gap">join loose parts</label><output data-k="gap"></output></h3><input type="range" id="sh-gap" min="-1" max="32" step="1"><p class="hint">raise it when one sprite comes apart, lower it when two stick together.</p></div>
   <div class="sh-block"><h3>background<button type="button" class="link-button" data-do="reset-colors" hidden>automatic</button></h3><p class="sh-lab">around the sprites</p><div class="sh-chips" data-colors="page"></div><p class="sh-lab">inside the frames</p><div class="sh-chips" data-colors="cells"></div>
    <h3 style="margin-top:14px"><label for="sh-tolerance">colour match</label><output data-k="tolerance"></output></h3><input type="range" id="sh-tolerance" min="0" max="64" step="1">
    <h3 style="margin-top:14px">holes in a sprite</h3><div class="sh-seg" role="group" aria-label="background colour enclosed by a sprite"><button type="button" data-holes="auto">automatic</button><button type="button" data-holes="clear">clear</button><button type="button" data-holes="keep">keep</button></div></div>
   <div class="sh-block" data-k="left"><h3>left out</h3><div class="sh-left"></div></div>
   <div class="sh-block sh-switch"><span id="sh-trim-label">trim empty edges</span><label class="toggle"><input type="checkbox" data-k="trim" aria-labelledby="sh-trim-label"><span></span></label></div><p class="hint" style="margin-top:-12px">off keeps every frame the same size, so animations line up.</p>
  </div><div class="sh-save"><progress max="1" hidden aria-label="saving sprites"></progress><p class="hint" data-k="saved" role="status"></p><button type="button" class="primary" data-do="save">save sprites</button><button type="button" class="secondary" data-do="save-all" hidden></button></div></div>
 </div>
</div>`;

export function initSheetCutter({mount,recordHistory}){
 const style=document.createElement('style');style.textContent=css;document.head.append(style);mount.innerHTML=markup;
 const q=s=>mount.querySelector(s),all=s=>[...mount.querySelectorAll(s)],k=name=>q('[data-k="'+name+'"]');
 const input=q('input[type=file]'),drop=q('.drop'),work=q('.sh-work'),stage=q('.sh-stage'),canvas=q('.sh-stage canvas'),context=canvas.getContext('2d'),note=q('.sh-note'),still=matchMedia('(prefers-reduced-motion:reduce)');
 let sheets=[],now=null,art=null,active=false,tool='select',view='sheet',picking=null,selected=new Set(),hover=null,drag=null,knife=null,saving=false,nextKey=1,frame=0,glide=null,noteTimer=0,order=new Map();

 // ---- worker: every call gets an answer, also when the worker dies
 let worker=null,calls=new Map(),callId=0;
 function stop(why){worker?.terminate();worker=null;const lost=[...calls.values()];calls.clear();for(const c of lost)c.fail(new Error(why));}
 function call(action,data,progress){
  if(!worker){
   worker=new Worker('/sheet/worker.js');
   worker.onmessage=({data:m})=>{const c=calls.get(m.id);if(!c)return;if(m.progress!==undefined){c.progress?.(m.progress);return;}calls.delete(m.id);m.error?c.fail(new Error(m.error)):c.done(m.result);};
   worker.onerror=e=>{e.preventDefault?.();stop('the cutter stopped. this sheet may be too big for the free memory');};
  }
  return new Promise((done,fail)=>{const id=++callId;calls.set(id,{done,fail,progress});worker.postMessage({id,action,...data});});
 }

 // ---- messages
 function say(text='',bad=false,stay=false){clearTimeout(noteTimer);note.textContent=text;note.classList.toggle('error-text',bad);if(text&&!stay)noteTimer=setTimeout(()=>{note.textContent='';note.classList.remove('error-text');},bad?7000:4200);}
 const hints={hand:'drag to move around. scroll to zoom.',draw:'drag a box around a sprite.',knife:'point at a box and click to cut it. near the top or bottom the cut goes down, near the sides it goes across.'};

 // ---- sheets
 function addFiles(files){
  const list=[...files];q('.sh-error').textContent='';if(!list.length)return;
  const images=list.filter(f=>/^image\//.test(f.type)||/\.(png|webp|gif|bmp|jpe?g)$/i.test(f.name));
  if(!images.length){const text='those are not images. choose png, webp, gif, bmp or jpg files.';if(work.hidden)q('.sh-error').textContent=text;else say(text,true);return;}
  const added=images.map(file=>({key:nextKey++,file,state:'waiting',boxes:[],options:freshOptions(),trim:false,undo:[],redo:[],camera:null,found:null}));
  sheets.push(...added);const names=sheetNames(sheets.map(s=>s.file.name));sheets.forEach((s,i)=>s.name=names[i]);
  work.hidden=false;q('.sh-start').hidden=true;if(images.length<list.length)say(plural(list.length-images.length,'file')+' skipped: not an image');
  if(!now||now.state==='error')open(added[0]);else tabs();
  void readWaiting();
 }
 let reading=false;
 async function readWaiting(){
  if(reading)return;reading=true;
  try{for(;;){const s=sheets.find(s=>s.state==='waiting');if(!s)break;await find(s);}}finally{reading=false;panel();}
 }
 const settings=s=>{const {page,cells,gap,tolerance,holes,find}=s.options;return {...(page?{page}:{}),...(cells?{cells}:{}),gap,tolerance,holes:holes==='auto'?'auto':holes==='clear',frames:find!=='drawings'};};
 /** Finds the sprites of a sheet again. `keep` leaves the boxes alone and only refreshes the background. */
 async function find(s,keep=false){
  const turn=s.turn=(s.turn||0)+1;s.state='reading';s.error='';tabs();panel();
  try{
   // Dragging a slider asks many times; only the last request is worth doing.
   await s.pending?.catch(()=>{});if(turn!==s.turn||!sheets.includes(s))return;
   const pixels=s===now&&art?.key!==s.key,r=await(s.pending=call('detect',{key:s.key,file:s.file,options:settings(s),pixels}));
   if(turn!==s.turn||!sheets.includes(s))return;
   Object.assign(s,{w:r.w,h:r.h,found:{page:r.page,cells:r.cells},state:'ready'});
   if(!keep){
    if(s.options.find==='grid')try{s.boxes=gridBoxes(r.w,r.h,gridValues(s)).map(b=>{const full=contentBox(r.bg,r.w,b);return {...b,kind:full?'sprite':'empty',on:!!full};});s.gridError='';}catch(e){s.boxes=[];s.gridError=e.message;}
    else s.boxes=r.boxes.map(b=>({...b,on:b.kind==='sprite'}));
   }
   if(s===now){
    if(r.rgba||art?.key===s.key)show(s,r);else await loadArt(s);
    selected.clear();renumber();if(!keep&&!s.boxes.length)say(s.gridError||'no sprites found. pick the background colour, or draw the boxes yourself.',true);
   }
  }catch(e){if(turn!==s.turn)return;s.state='error';s.error=e.message;if(s===now){art=null;say('');}}
  tabs();panel();paint();
 }
 async function loadArt(s){
  const turn=s.turn;const r=await call('detect',{key:s.key,file:s.file,options:settings(s),pixels:true});
  if(s!==now||turn!==s.turn)return;show(s,r);tabs();panel();paint();
 }
 function show(s,r){
  const {w,h}=r,rgba=r.rgba||art.rgba,paper=document.createElement('canvas'),cut=document.createElement('canvas');
  const same=art?.key===s.key;paper.width=cut.width=w;paper.height=cut.height=h;
  if(same)paper.getContext('2d').drawImage(art.paper,0,0);else paper.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(rgba.buffer),w,h),0,0);
  const clean=new ImageData(new Uint8ClampedArray(rgba),w,h),px=new Uint32Array(clean.data.buffer);for(let i=0;i<px.length;i++)if(r.bg[i])px[i]=0;
  cut.getContext('2d').putImageData(clean,0,0);art={key:s.key,rgba,paper,cut,bg:r.bg,w,h};
  if(!s.camera){measure();s.camera=fitCamera(s);}
 }
 function open(s){
  if(s===now)return;
  now=s;art=null;selected.clear();hover=knife=null;setPicking(null);order=new Map();say('');if(!saving){k('saved').textContent='';delete k('saved').dataset.outcome;}tabs();panel();paint();
  if(s?.state==='ready'){renumber();say('opening '+s.name+'…',false,true);loadArt(s).catch(e=>{if(s===now)say(e.message,true);});}
  q('.sh-tabs li.on')?.scrollIntoView({block:'nearest',inline:'nearest'});
 }
 function remove(s){
  const i=sheets.indexOf(s);sheets.splice(i,1);s.turn=(s.turn||0)+1;
  if(!sheets.length){now=art=null;work.hidden=true;q('.sh-start').hidden=false;tabs();stop('closed');k('saved').textContent='';drop.focus();return;}
  if(s===now){now=null;open(sheets[Math.min(i,sheets.length-1)]);}else tabs();panel();
 }
 function tabs(){
  const list=q('.sh-tabs'),old=list.scrollLeft;
  list.replaceChildren(...sheets.map(s=>{
   const li=document.createElement('li'),b=document.createElement('button'),x=document.createElement('button'),name=document.createElement('span'),count=document.createElement('span');
   li.classList.toggle('on',s===now);b.type=x.type='button';name.textContent=s.name;count.className='sh-count'+(s.state==='error'?' bad':'');
   count.textContent=s.state==='ready'?s.boxes.filter(b=>b.on).length:s.state==='error'?'failed':'…';b.title=s.file.name+(s.error?': '+s.error:'');b.append(name,count);if(s===now)b.setAttribute('aria-current','true');b.onclick=()=>open(s);
   x.className='sh-x';x.innerHTML=icon('close');x.title=x.ariaLabel='close '+s.name;x.onclick=()=>remove(s);li.append(b,x);return li;
  }));list.scrollLeft=old;
 }

 // A sprite without the pixels of a neighbour that reaches into its box, the way it is saved.
 function alone(size,b){const own=cutBox(art.rgba,art.bg,art.w,size,hiddenIn(b)),c=document.createElement('canvas');c.width=own.w;c.height=own.h;c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(own.rgba.buffer),own.w,own.h),0,0);return c;}

 // ---- history of changes
 const snapshot=s=>({boxes:s.boxes,options:s.options});
 function remember(s=now){s.undo.push(snapshot(s));if(s.undo.length>80)s.undo.shift();s.redo=[];}
 function edit(boxes,pick=[]){remember();now.boxes=boxes;selected=new Set(pick);renumber();tabs();panel();paint();}
 function travel(from,to){
  if(!now?.[from].length||now.state!=='ready')return;
  now[to].push(snapshot(now));const was=now.options,back=now[from].pop();now.boxes=back.boxes;now.options=back.options;selected.clear();renumber();
  if(JSON.stringify(settings({options:was}))!==JSON.stringify(settings(now)))void find(now,true);else{tabs();panel();paint();}
 }
 function setOptions(change){
  if(!now||!['ready','reading'].includes(now.state))return;
  const edited=now.touched,key=Object.keys(change).join(),time=performance.now(),last=now.last;
  // Several steps of one slider count as one change to undo.
  if(edited||!last||last.key!==key||time-last.time>1500||last.size!==now.undo.length)remember();
  now.last={key,time,size:now.undo.length};now.options={...now.options,...change};now.touched=false;if(edited)say('sprites found again. undo brings your own boxes back.');void find(now);
 }
 const change=(boxes,pick)=>{now.touched=true;edit(boxes,pick);};
 function renumber(){order=new Map(now?readingOrder(now.boxes.filter(b=>b.on)).map((b,i)=>[b,i+1]):[]);}

 // ---- side panel
 function gridValues(s){const g=s.options.grid;return {margin:g.margin,spacing:g.spacing,...(g.by==='size'?{width:g.width,height:g.height}:{columns:g.columns,rows:g.rows})};}
 const press=(selector,test)=>{for(const b of all(selector))b.setAttribute('aria-pressed',String(test(b)));};
 function swatch(color,kind){
  const chip=document.createElement('span'),dot=document.createElement('i'),x=document.createElement('button'),label=color?hex(color):'transparent';
  chip.className='sh-chip';dot.style.background=color?hex(color):checker;x.type='button';x.innerHTML=icon('close');x.title=x.ariaLabel='remove '+label;
  x.onclick=()=>setOptions({page:now.found.page,cells:now.found.cells,[kind]:now.found[kind].filter(c=>c!==color)});chip.append(dot,label,x);return chip;
 }
 function panel(){
  const s=now,ready=s?.state==='ready',busy=s&&['waiting','reading'].includes(s.state);stage.classList.toggle('busy',!!busy||ready&&art?.key!==s.key);
  if(!s)return;
  const o=s.options,on=s.boxes.filter(b=>b.on);
  if(busy)say(s.found?'finding sprites…':'reading '+s.name+'…',false,true);else if(/…$/.test(note.textContent))say('');
  if(s.state==='error')say(s.error,true,true);
  press('[data-find]',b=>b.dataset.find===o.find);press('[data-holes]',b=>b.dataset.holes===o.holes);press('[data-by]',b=>b.dataset.by===o.grid.by);press('[data-tool-pick]',b=>b.dataset.toolPick===tool);press('[data-view]',b=>b.dataset.view===view);
  k('find-hint').textContent={auto:'cuts frames when the sheet has them, and loose drawings when it does not.',drawings:'ignores frames and cuts out every separate drawing.',grid:'cuts the sheet into equal cells and skips the empty ones.'}[o.find];
  k('grid').hidden=o.find!=='grid';k('join').hidden=o.find==='grid';
  for(const f of all('[data-grid]')){f.parentNode.hidden=['width','height'].includes(f.dataset.grid)?o.grid.by!=='size':['columns','rows'].includes(f.dataset.grid)&&o.grid.by!=='count';if(document.activeElement!==f)f.value=o.grid[f.dataset.grid];if(!s.gridError)f.removeAttribute('aria-invalid');}
  q('#sh-gap').value=o.gap==='auto'?-1:o.gap;k('gap').textContent=o.gap==='auto'?'automatic':o.gap+' px';q('#sh-tolerance').value=o.tolerance;k('tolerance').textContent=o.tolerance?'± '+o.tolerance:'exact';
  q('[data-do=reset-colors]').hidden=!o.page&&!o.cells;
  for(const kind of ['page','cells']){
   const box=q('[data-colors='+kind+']'),add=document.createElement('button');add.type='button';add.className='sh-add';add.innerHTML=icon('pick')+'pick';add.setAttribute('aria-pressed',String(picking===kind));add.setAttribute('aria-label','pick a background colour '+(kind==='page'?'around the sprites':'inside the frames'));add.disabled=!ready;add.onclick=()=>setPicking(picking===kind?null:kind);
   box.replaceChildren(...(s.found?s.found[kind].map(c=>swatch(c,kind)):[]),add);
  }
  const groups=[['text','label'],['line','line'],['empty','empty frame']].map(([kind,word])=>({kind,word,boxes:s.boxes.filter(b=>b.kind===kind)})).filter(g=>g.boxes.length);
  k('left').hidden=!groups.length;
  q('.sh-left').replaceChildren(...groups.map(({kind,word,boxes})=>{
   const row=document.createElement('div'),text=document.createElement('span'),b=document.createElement('button'),out=boxes.some(b=>!b.on);text.textContent=plural(boxes.length,word);b.type='button';b.className='link-button';b.dataset.left=kind;b.textContent=out?'include':'leave out';
   b.onclick=()=>{change(now.boxes.map(x=>x.kind===kind?{...x,on:out}:x));};row.append(text,b);return row;
  }));
  k('trim').checked=s.trim;
  q('[data-do=undo]').disabled=!ready||!s.undo.length;q('[data-do=redo]').disabled=!ready||!s.redo.length;
  const save=q('[data-do=save]'),every=q('[data-do=save-all]'),waiting=sheets.some(s=>['waiting','reading'].includes(s.state)),total=sheets.reduce((n,s)=>n+s.boxes.filter(b=>b.on).length,0);
  save.disabled=!ready||!on.length||saving;save.textContent=on.length?'save '+plural(on.length,'sprite')+' as zip':'save sprites';
  every.hidden=sheets.length<2;every.disabled=waiting||saving||!total;every.textContent=waiting?'reading sheets…':'save all '+sheets.filter(s=>s.boxes.length).length+' sheets';
  // Selection
  const picked=[...selected],bar=q('.sh-pick');bar.classList.toggle('away',!picked.length||!ready);
  if(picked.length){
   bar.querySelector('strong').textContent=picked.length===1?(picked[0].x1-picked[0].x0)+' × '+(picked[0].y1-picked[0].y0):picked.length.toLocaleString('en')+' selected';
   q('[data-do=merge]').disabled=picked.length<2;q('[data-do=toggle]').textContent=picked.some(b=>!b.on)?'include':'leave out';q('[data-do=save-one]').textContent=picked.length>1?'save zip':'save png';q('[data-do=save-one]').disabled=saving;
  }
  const one=q('.sh-one'),b=picked.length===1&&art?.key===s.key?picked[0]:null,c=one.querySelector('canvas');
  if(!b){c.getContext('2d').clearRect(0,0,c.width,c.height);one.querySelector('strong').textContent=picked.length?picked.length.toLocaleString('en')+' boxes selected':'nothing selected';one.querySelector('.hint').textContent=picked.length?'':'click a box to see it here.';}
  if(b){
   const size=s.trim&&contentBox(art.bg,art.w,b)||b,w=size.x1-size.x0,h=size.y1-size.y0,dpr=devicePixelRatio||1,side=Math.round(92*dpr),fit=Math.min((side-10*dpr)/w,(side-10*dpr)/h),z=fit>=1?Math.floor(fit):fit,g=c.getContext('2d');
   c.width=c.height=side;g.imageSmoothingEnabled=z<1;g.drawImage(b.hide?alone(size,b):art.cut,b.hide?0:size.x0,b.hide?0:size.y0,w,h,Math.round((side-w*z)/2),Math.round((side-h*z)/2),w*z,h*z);
   one.querySelector('strong').textContent=b.on?spriteNames(s.name,on.length)[order.get(b)-1]:{text:'label',line:'line',empty:'empty frame'}[b.kind]||'left out';one.querySelector('.hint').textContent=w+' × '+h+' px'+(b.on?'':' · left out');
  }
 }

 // ---- view
 const camera=()=>now?.camera;
 let vw=0,vh=0;
 function measure(){vw=stage.clientWidth;vh=stage.clientHeight;const dpr=devicePixelRatio||1,w=Math.round(vw*dpr),h=Math.round(vh*dpr);if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h;}}
 // Leaves room for the tools, so they never cover the first row of sprites.
 function fitCamera(s){const top=vw<420?106:60,room=vh-top-12,z=Math.min((vw-24)/s.w,room/s.h,8),step=z>=1?Math.floor(z):z;return {z:step,x:(vw-s.w*step)/2,y:top+(room-s.h*step)/2};}
 const limit=z=>Math.min(48,Math.max(Math.min(.05,fitCamera(now).z),z));
 function clamp(c){const keep=60;c.x=Math.min(vw-keep,Math.max(keep-now.w*c.z,c.x));c.y=Math.min(vh-keep,Math.max(keep-now.h*c.z,c.y));return c;}
 function moveTo(target){
  if(still.matches||!now.camera){now.camera=target;glide=null;paint();return;}
  glide={sheet:now,from:{...now.camera},to:target,start:performance.now()};paint();
 }
 function zoomAt(factor,x=vw/2,y=vh/2,smooth=false){
  if(!art)return;const c=glide?.to||camera(),z=limit(c.z*factor),wx=(x-c.x)/c.z,wy=(y-c.y)/c.z,next=clamp({z,x:x-wx*z,y:y-wy*z});
  if(smooth)moveTo(next);else{glide=null;now.camera=next;paint();}
 }
 function paint(){if(!frame)frame=requestAnimationFrame(draw);}
 function draw(time){
  frame=0;if(!active||work.hidden)return;measure();const dpr=devicePixelRatio||1,g=context;g.setTransform(1,0,0,1,0,0);g.clearRect(0,0,canvas.width,canvas.height);
  if(!now||!art||art.key!==now.key||!camera())return;
  if(glide){
   if(glide.sheet!==now)glide=null;
   else{const t=Math.min(1,Math.max(0,(time-glide.start)/260)),e=1-(1-t)**3,{from:a,to:b}=glide,z=a.z*(b.z/a.z)**e,part=Math.abs(b.z-a.z)<1e-6?e:(z-a.z)/(b.z-a.z);now.camera={z,x:a.x+(b.x-a.x)*part,y:a.y+(b.y-a.y)*part};if(t<1)paint();else{now.camera=glide.to;glide=null;}}
  }
  const {x,y,z}=camera();q('.sh-zoom output').textContent=(z*100<10?(z*100).toFixed(1):Math.round(z*100))+'%';
  g.setTransform(dpr,0,0,dpr,0,0);
  if(view==='cut'){g.save();g.beginPath();g.rect(x,y,art.w*z,art.h*z);g.clip();const s=8;g.fillStyle='#18211c';g.fillRect(0,0,vw,vh);g.fillStyle='#26322b';for(let j=0;j*s<vh;j++)for(let i=j&1;i*s<vw;i+=2)g.fillRect(i*s,j*s,s,s);g.restore();}
  else{g.fillStyle='#141b17';g.fillRect(x,y,art.w*z,art.h*z);}
  // Only the visible part, on whole device pixels, so nothing is smeared when zoomed in.
  const X=Math.round(x*dpr)/dpr,Y=Math.round(y*dpr)/dpr,x0=Math.max(0,Math.floor(-X/z)),y0=Math.max(0,Math.floor(-Y/z)),x1=Math.min(art.w,Math.ceil((vw-X)/z)),y1=Math.min(art.h,Math.ceil((vh-Y)/z));
  if(x1>x0&&y1>y0){g.imageSmoothingEnabled=z<1;g.imageSmoothingQuality='medium';g.drawImage(view==='cut'?art.cut:art.paper,x0,y0,x1-x0,y1-y0,X+x0*z,Y+y0*z,(x1-x0)*z,(y1-y0)*z);}
  const shown=b=>b.x1>=x0&&b.x0<=x1&&b.y1>=y0&&b.y0<=y1,rect=b=>[X+b.x0*z,Y+b.y0*z,(b.x1-b.x0)*z,(b.y1-b.y0)*z],moved=b=>drag?.live?.get(b)||b;
  const list=now.boxes.filter(shown),keep=[],out=[],mine=[];for(const b of list)(selected.has(b)?mine:b.on?keep:out).push(b);
  g.fillStyle='#0b100d8c';g.strokeStyle='#8a998f';g.lineWidth=1;g.setLineDash([4,3]);for(const b of out){const r=rect(b);g.fillRect(...r);g.strokeRect(...r);}g.setLineDash([]);
  g.beginPath();for(const b of keep)g.rect(...rect(b));g.strokeStyle='#0b100dcc';g.lineWidth=3;g.stroke();g.strokeStyle='#c4ff72';g.lineWidth=1.25;g.stroke();
  if(hover&&!selected.has(hover)&&!drag){g.fillStyle='#c4ff7226';g.fillRect(...rect(hover));}
  for(const b of mine){const r=rect(moved(b));g.fillStyle='#c4ff721c';g.fillRect(...r);g.strokeStyle='#0b100d';g.lineWidth=5;g.strokeRect(...r);g.strokeStyle='#f2f7f3';g.lineWidth=2;g.strokeRect(...r);}
  g.font='600 11px Bahnschrift,system-ui,sans-serif';g.textBaseline='middle';
  if(!drag)for(const b of keep.concat(mine)){const n=order.get(b),[a,c,w,h]=rect(b);if(!n||w<44||h<34)continue;const label=String(n),tw=g.measureText(label).width+8;g.fillStyle=selected.has(b)?'#f2f7f3':'#c4ff72';g.fillRect(a,c,tw,15);g.fillStyle='#192111';g.fillText(label,a+4,c+8);}
  if(selected.size===1&&tool==='select'){const [a,c,w,h]=rect(moved([...selected][0]));for(const [i,j] of handles(w,h)){g.fillStyle='#0b100d';g.fillRect(a+w*i-5,c+h*j-5,10,10);g.fillStyle='#c4ff72';g.fillRect(a+w*i-3.5,c+h*j-3.5,7,7);}}
  if(drag?.frame){const r=rect(drag.frame);g.fillStyle='#c4ff721f';g.fillRect(...r);g.strokeStyle='#0b100d';g.lineWidth=4;g.strokeRect(...r);g.strokeStyle='#c4ff72';g.lineWidth=1.5;if(drag.kind==='marquee')g.setLineDash([5,4]);g.strokeRect(...r);g.setLineDash([]);}
  if(tool==='knife'&&knife){const [a,c,w,h]=rect(knife.box),up=knife.axis==='x',p=up?X+knife.at*z:Y+knife.at*z;g.beginPath();if(up){g.moveTo(p,c-6);g.lineTo(p,c+h+6);}else{g.moveTo(a-6,p);g.lineTo(a+w+6,p);}g.strokeStyle='#0b100d';g.lineWidth=4;g.stroke();g.strokeStyle='#ff9eaa';g.lineWidth=2;g.stroke();}
 }
 const handles=(w,h)=>[[0,0],[1,0],[0,1],[1,1],...(w>34?[[.5,0],[.5,1]]:[]),...(h>34?[[0,.5],[1,.5]]:[])];

 // ---- pointer
 const point=e=>{const r=canvas.getBoundingClientRect(),x=e.clientX-r.left,y=e.clientY-r.top,c=camera();return {x,y,sx:(x-c.x)/c.z,sy:(y-c.y)/c.z};};
 const within=(v,max)=>Math.min(max,Math.max(0,v));
 function boxAt(p){let best=null,least=Infinity;for(const b of now.boxes)if(p.sx>=b.x0&&p.sx<b.x1&&p.sy>=b.y0&&p.sy<b.y1){const a=(b.x1-b.x0)*(b.y1-b.y0)*(b.on?1:1e9);if(a<least){least=a;best=b;}}return best;}
 function handleAt(p){if(selected.size!==1)return null;const b=[...selected][0],{x,y,z}=camera(),w=(b.x1-b.x0)*z,h=(b.y1-b.y0)*z;return handles(w,h).find(([i,j])=>Math.abs(p.x-x-b.x0*z-w*i)<=8&&Math.abs(p.y-y-b.y0*z-h*j)<=8)||null;}
 function cutAt(p){
  const box=boxAt(p);if(!box)return null;const w=box.x1-box.x0,h=box.y1-box.y0,fx=Math.min(p.sx-box.x0,box.x1-p.sx)/w,fy=Math.min(p.sy-box.y0,box.y1-p.sy)/h,axis=h<2||w>1&&fy<=fx?'x':'y',size=axis==='x'?w:h;if(size<2)return null;
  const from=axis==='x'?box.x0:box.y0;return {box,axis,at:Math.min(from+size-1,Math.max(from+1,Math.round(axis==='x'?p.sx:p.sy)))};
 }
 function cursor(p){
  let c='default';if(picking||tool==='draw')c='crosshair';else if(tool==='hand')c='grab';else if(tool==='knife')c=knife?'crosshair':'default';
  else if(p){const h=handleAt(p);c=h?h[0]===.5?'ns-resize':h[1]===.5?'ew-resize':h[0]===h[1]?'nwse-resize':'nesw-resize':hover?(selected.has(hover)?'move':'pointer'):'default';}
  canvas.style.cursor=drag?.kind==='pan'?'grabbing':space?'grab':c;
 }
 const touches=new Map();let space=false,pinch=null;
 const usable=()=>now?.state==='ready'&&art?.key===now.key;
 canvas.onpointerdown=e=>{
  if(!usable())return;canvas.focus({preventScroll:true});canvas.setPointerCapture(e.pointerId);const p=point(e);glide=null;
  if(e.pointerType==='touch'){touches.set(e.pointerId,e);if(touches.size===2){drag=null;const [a,b]=[...touches.values()].map(point);pinch={gap:Math.hypot(a.x-b.x,a.y-b.y),x:(a.x+b.x)/2,y:(a.y+b.y)/2};paint();return;}}
  if(e.button===1||e.button===0&&(tool==='hand'||space)&&!picking){e.preventDefault();drag={kind:'pan',x:p.x,y:p.y,camera:{...camera()}};cursor(p);return;}
  if(e.button!==0)return;
  if(picking){pick(p);return;}
  if(tool==='knife'){knife=cutAt(p);if(knife)slice(knife);return;}
  const sx=within(Math.floor(p.sx),now.w),sy=within(Math.floor(p.sy),now.h);
  if(tool==='draw'){drag={kind:'draw',sx,sy,frame:null};return;}
  const handle=handleAt(p),hit=boxAt(p),more=e.shiftKey||e.ctrlKey||e.metaKey;
  if(handle&&!more){const b=[...selected][0];drag={kind:'size',handle,box:b,p,live:new Map([[b,b]])};}
  else if(hit){
   if(more){selected.has(hit)?selected.delete(hit):selected.add(hit);panel();paint();return;}
   if(!selected.has(hit)){selected=new Set([hit]);panel();}
   drag={kind:'move',p,hit,live:null};
  }else{if(!more)selected.clear();panel();drag={kind:'marquee',sx:p.sx,sy:p.sy,base:new Set(selected),frame:null};}
  paint();
 };
 canvas.onpointermove=e=>{
  if(!usable())return;const p=point(e);
  if(e.pointerType==='touch'&&touches.has(e.pointerId)){touches.set(e.pointerId,e);if(pinch&&touches.size===2){const [a,b]=[...touches.values()].map(point),gap=Math.hypot(a.x-b.x,a.y-b.y),x=(a.x+b.x)/2,y=(a.y+b.y)/2;now.camera.x+=x-pinch.x;now.camera.y+=y-pinch.y;zoomAt(gap/Math.max(1,pinch.gap),x,y);pinch={gap,x,y};return;}}
  if(pinch)return;
  if(!drag){hover=boxAt(p);knife=tool==='knife'&&!picking?cutAt(p):null;cursor(p);paint();return;}
  if(drag.kind==='pan'){now.camera=clamp({z:drag.camera.z,x:drag.camera.x+p.x-drag.x,y:drag.camera.y+p.y-drag.y});}
  else if(drag.kind==='draw'||drag.kind==='marquee'){
   const ex=within(p.sx,now.w),ey=within(p.sy,now.h),whole=drag.kind==='draw',a=[Math.min(drag.sx,ex),Math.min(drag.sy,ey),Math.max(drag.sx,ex),Math.max(drag.sy,ey)],r=whole?[Math.floor(a[0]),Math.floor(a[1]),Math.ceil(a[2]),Math.ceil(a[3])]:a;
   drag.frame={x0:r[0],y0:r[1],x1:r[2],y1:r[3]};
   if(whole)say((r[2]-r[0])+' × '+(r[3]-r[1])+' px',false,true);
   else{const f=drag.frame;selected=new Set(drag.base);for(const b of now.boxes)if(b.x0<f.x1&&b.x1>f.x0&&b.y0<f.y1&&b.y1>f.y0&&(b.on||e.altKey))selected.add(b);panel();}
  }else if(drag.kind==='move'){
   if(!drag.live&&Math.hypot(p.x-drag.p.x,p.y-drag.p.y)<4)return;
   let dx=Math.round(p.sx-drag.p.sx),dy=Math.round(p.sy-drag.p.sy);const c=[...selected].reduce((a,b)=>({x0:Math.min(a.x0,b.x0),y0:Math.min(a.y0,b.y0),x1:Math.max(a.x1,b.x1),y1:Math.max(a.y1,b.y1)}));
   dx=Math.max(-c.x0,Math.min(now.w-c.x1,dx));dy=Math.max(-c.y0,Math.min(now.h-c.y1,dy));drag.live=new Map([...selected].map(b=>[b,{...b,x0:b.x0+dx,x1:b.x1+dx,y0:b.y0+dy,y1:b.y1+dy}]));drag.changed=dx||dy;
  }else if(drag.kind==='size'){
   const b=drag.box,[i,j]=drag.handle,n={...b},dx=Math.round(p.sx-drag.p.sx),dy=Math.round(p.sy-drag.p.sy);
   if(i===0)n.x0=within(b.x0+dx,b.x1-1);if(i===1)n.x1=Math.max(b.x0+1,Math.min(now.w,b.x1+dx));if(j===0)n.y0=within(b.y0+dy,b.y1-1);if(j===1)n.y1=Math.max(b.y0+1,Math.min(now.h,b.y1+dy));
   drag.live=new Map([[b,n]]);drag.changed=['x0','y0','x1','y1'].some(k=>n[k]!==b[k]);say((n.x1-n.x0)+' × '+(n.y1-n.y0)+' px',false,true);
  }
  cursor(p);paint();
 };
 function release(e){
  touches.delete(e.pointerId);if(pinch){if(!touches.size)pinch=null;return;}
  const d=drag;drag=null;if(!d||!usable())return;
  if(d.kind==='draw'||d.kind==='size')say('');
  if(e.type!=='pointercancel'){
   if(d.kind==='draw'&&d.frame&&d.frame.x1-d.frame.x0>1&&d.frame.y1-d.frame.y0>1){const b={...d.frame,kind:'sprite',on:true};change([...now.boxes,b],[b]);}
   else if(d.live&&d.changed){const moved=[...d.live.values()].map(b=>({...b,kind:b.on?'sprite':b.kind}));const swap=new Map([...d.live.keys()].map((b,i)=>[b,moved[i]]));change(now.boxes.map(b=>swap.get(b)||b),moved);}
   else if(d.kind==='move'&&selected.size>1&&!d.live){selected=new Set([d.hit]);panel();}
  }
  cursor(point(e));paint();
 }
 canvas.onpointerup=canvas.onpointercancel=release;
 canvas.onpointerleave=()=>{if(!drag){hover=knife=null;paint();}};
 canvas.ondblclick=e=>{if(!usable()||tool!=='select'||picking)return;const b=boxAt(point(e));if(b&&!b.on)act.toggle();};
 stage.addEventListener('wheel',e=>{if(!usable())return;e.preventDefault();const r=canvas.getBoundingClientRect(),amount=Math.max(-80,Math.min(80,e.deltaY*(e.deltaMode===1?30:1)));zoomAt(Math.exp(-amount*.0032),e.clientX-r.left,e.clientY-r.top,Math.abs(amount)>=50);},{passive:false});

 // ---- picking background colours
 function setPicking(kind){picking=kind;if(kind)say('click the '+(kind==='page'?'colour around the sprites':'background colour inside a frame')+' on the sheet.',false,true);else if(/^click the/.test(note.textContent))say('');cursor();if(now){panel();paint();}}
 function pick(p){
  const x=Math.floor(p.sx),y=Math.floor(p.sy);if(x<0||y<0||x>=now.w||y>=now.h)return;
  const i=(y*now.w+x)*4,c=art.rgba,color=c[i+3]?(c[i]|c[i+1]<<8|c[i+2]<<16|c[i+3]<<24)>>>0:0,kind=picking,{page,cells}=now.found;setPicking(null);
  if(now.found[kind].includes(color)){say('that colour is already on the list.');return;}
  // A colour can only do one job, so picking it for one list takes it off the other.
  setOptions({page:page.filter(v=>v!==color),cells:cells.filter(v=>v!==color),[kind]:[...now.found[kind],color]});
 }

 // ---- actions
 function setTool(name){tool=name;knife=null;setPicking(null);say(hints[name]||'');cursor();panel();paint();}
 function slice({box,axis,at}){const a=axis==='x'?{...box,x1:at}:{...box,y1:at},b=axis==='x'?{...box,x0:at}:{...box,y0:at};a.kind=b.kind=box.on?'sprite':box.kind;knife=null;change(now.boxes.flatMap(x=>x===box?[a,b]:[x]),[a,b]);}
 function nudge(dx,dy){const list=[...selected];if(!list.length||list.some(b=>b.x0+dx<0||b.y0+dy<0||b.x1+dx>now.w||b.y1+dy>now.h))return;const next=new Map(list.map(b=>[b,{...b,x0:b.x0+dx,x1:b.x1+dx,y0:b.y0+dy,y1:b.y1+dy}]));change(now.boxes.map(b=>next.get(b)||b),[...next.values()]);}
 function store(blob,name){const a=document.createElement('a'),href=URL.createObjectURL(blob);a.href=href;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(href),60000);recordHistory(name,blob);}
 async function save(list,name,zip){
  if(saving)return;saving=true;const bar=q('.sh-save progress'),text=k('saved');delete text.dataset.outcome;text.classList.remove('error-text');bar.hidden=false;bar.value=0;text.textContent='saving '+plural(list.reduce((n,s)=>n+s.boxes.length,0),'sprite')+'…';panel();
  try{const {blob}=await call('cut',{sheets:list,zip},n=>{bar.value=n*.99;});store(blob,name);text.dataset.outcome='done';text.textContent='saved '+name;}
  catch(e){text.classList.add('error-text');text.textContent=e.message;}
  finally{saving=false;bar.hidden=true;panel();}
 }
 const job=(s,boxes,names)=>({key:s.key,file:s.file,options:settings(s),trim:s.trim,boxes:boxes.map(({x0,y0,x1,y1,hide})=>({x0,y0,x1,y1,hide})),names});
 const act={
  browse:()=>input.click(),undo:()=>travel('undo','redo'),redo:()=>travel('redo','undo'),
  in:()=>zoomAt(1.6,undefined,undefined,true),out:()=>zoomAt(1/1.6,undefined,undefined,true),fit:()=>{if(usable())moveTo(fitCamera(now));},
  merge(){const list=[...selected];if(list.length<2)return;const box={x0:Math.min(...list.map(b=>b.x0)),y0:Math.min(...list.map(b=>b.y0)),x1:Math.max(...list.map(b=>b.x1)),y1:Math.max(...list.map(b=>b.y1)),kind:'sprite',on:true};change([...now.boxes.filter(b=>!selected.has(b)),box],[box]);},
  split(){const parts=new Map([...selected].map(b=>[b,splitBox(art.bg,art.w,b)]).filter(([,p])=>p.length>1).map(([b,p])=>[b,p.map(x=>({...x,kind:b.on?'sprite':b.kind,on:b.on}))]));if(!parts.size){say('nothing separate in there. use the cut tool (k) to choose the line yourself.');return;}change(now.boxes.flatMap(b=>parts.get(b)||[b]),[...parts.values()].flat());},
  tighten(){const next=new Map([...selected].map(b=>[b,contentBox(art.bg,art.w,b)]).filter(([b,c])=>c&&['x0','y0','x1','y1'].some(k=>c[k]!==b[k])).map(([b,c])=>[b,{...b,...c}]));if(!next.size){say('already as small as the drawing.');return;}change(now.boxes.map(b=>next.get(b)||b),[...selected].map(b=>next.get(b)||b));},
  toggle(){const on=[...selected].some(b=>!b.on),next=new Map([...selected].map(b=>[b,{...b,on}]));change(now.boxes.map(b=>next.get(b)||b),[...next.values()]);},
  delete(){if(selected.size)change(now.boxes.filter(b=>!selected.has(b)));},
  'save-one'(){const list=readingOrder([...selected]),names=spriteNames(now.name,order.size),extra=list.map((b,i)=>order.has(b)?names[order.get(b)-1]:now.name+'_extra_'+String(i+1).padStart(3,'0')+'.png');if(list.length)void save([job(now,list,extra)],list.length>1?now.name+'_selected.zip':extra[0],list.length>1);},
  save(){const list=[...order.keys()];if(list.length)void save([job(now,list,spriteNames(now.name,list.length))],now.name+'.zip',true);},
  'save-all'(){const list=sheets.map(s=>{const boxes=readingOrder(s.boxes.filter(b=>b.on));return job(s,boxes,spriteNames(s.name,boxes.length).map(n=>s.name+'/'+n));}).filter(s=>s.boxes.length);void save(list,'sprites.zip',true);},
  'reset-colors':()=>setOptions({page:null,cells:null})
 };
 const needsSheet=new Set(['merge','split','tighten','toggle','delete','save-one']);
 mount.addEventListener('click',e=>{
  const b=e.target.closest('button');if(!b||b.disabled)return;const d=b.dataset;
  if(d.do){e.stopPropagation();if(!needsSheet.has(d.do)||usable())act[d.do]();}
  else if(d.toolPick)setTool(d.toolPick);else if(d.view){view=d.view;panel();paint();}
  else if(d.find&&d.find!==now?.options.find)setOptions({find:d.find});else if(d.holes&&d.holes!==now?.options.holes)setOptions({holes:d.holes});
  else if(d.by&&d.by!==now?.options.grid.by)setOptions({grid:{...now.options.grid,by:d.by}});
 });
 q('#sh-gap').oninput=e=>{k('gap').textContent=+e.target.value<0?'automatic':e.target.value+' px';};q('#sh-gap').onchange=e=>setOptions({gap:+e.target.value<0?'auto':+e.target.value});
 q('#sh-tolerance').oninput=e=>{k('tolerance').textContent=+e.target.value?'± '+e.target.value:'exact';};q('#sh-tolerance').onchange=e=>setOptions({tolerance:+e.target.value});
 for(const f of all('[data-grid]'))f.onchange=()=>{
  const value=Number(f.value),least=Number(f.min);if(!f.value||!Number.isInteger(value)||value<least){f.setAttribute('aria-invalid','true');say('use a whole number, '+least+' or more.',true);return;}
  f.removeAttribute('aria-invalid');if(value!==now.options.grid[f.dataset.grid])setOptions({grid:{...now.options.grid,[f.dataset.grid]:value}});
 };
 k('trim').onchange=e=>{now.trim=e.target.checked;panel();};
 input.onchange=()=>{addFiles(input.files);input.value='';};
 drop.onclick=()=>input.click();drop.onkeydown=e=>{if(e.target===drop&&['Enter',' '].includes(e.key)){e.preventDefault();input.click();}};
 for(const [el,name] of [[drop,'drag'],[stage,'over']]){
  let depth=0;const off=()=>{depth=0;el.classList.remove(name);};
  el.addEventListener('dragenter',e=>{if(e.dataTransfer?.types.includes('Files')){e.preventDefault();depth++;el.classList.add(name);}});
  el.addEventListener('dragleave',()=>{if(--depth<=0)off();});el.addEventListener('drop',off);
 }
 mount.addEventListener('dragover',e=>{if(e.dataTransfer?.types.includes('Files'))e.preventDefault();});
 mount.addEventListener('drop',e=>{if(e.dataTransfer?.files.length){e.preventDefault();addFiles(e.dataTransfer.files);}});
 document.addEventListener('paste',e=>{if(!active||!e.clipboardData?.files.length)return;e.preventDefault();addFiles(e.clipboardData.files);});
 const typing=e=>e.target.closest?.('input:not([type=range]):not([type=checkbox]),textarea,select,[contenteditable]');
 document.addEventListener('keydown',e=>{
  if(!active||work.hidden||!usable()||typing(e))return;const key=e.key.toLowerCase(),ctrl=e.ctrlKey||e.metaKey;let used=true;
  if(ctrl&&key==='z')e.shiftKey?act.redo():act.undo();else if(ctrl&&key==='y')act.redo();else if(ctrl&&key==='a'){selected=new Set(now.boxes.filter(b=>b.on));panel();paint();}
  else if(ctrl||e.altKey)used=false;
  else if(key===' '&&!e.target.closest('button,input')){space=true;cursor();}
  else if({v:1,h:1,d:1,k:1}[key])setTool({v:'select',h:'hand',d:'draw',k:'knife'}[key]);
  else if(key==='f')act.fit();else if(key==='+'||key==='=')act.in();else if(key==='-')act.out();
  else if(key==='escape'){if(picking)setPicking(null);else if(selected.size){selected.clear();panel();paint();}else if(tool!=='select')setTool('select');}
  else if(selected.size&&['delete','backspace'].includes(key))act.delete();else if(selected.size&&{m:1,s:1,t:1}[key])act[{m:'merge',s:'split',t:'tighten'}[key]]();
  else if(selected.size&&key.startsWith('arrow')&&!e.target.closest('input,button')){const n=e.shiftKey?8:1;nudge(key==='arrowleft'?-n:key==='arrowright'?n:0,key==='arrowup'?-n:key==='arrowdown'?n:0);}
  else used=false;
  if(used)e.preventDefault();
 });
 document.addEventListener('keyup',e=>{if(e.key===' '&&space){space=false;cursor();}});window.addEventListener('blur',()=>{space=false;});
 new ResizeObserver(()=>{if(!active||!now?.camera||!vw){paint();return;}const w=vw,h=vh;measure();if(vw&&(w!==vw||h!==vh)){now.camera.x+=(vw-w)/2;now.camera.y+=(vh-h)/2;clamp(now.camera);}draw(performance.now());}).observe(stage);
 setTool('select');
 return {select(on){active=on;if(on){measure();paint();}}};
}
