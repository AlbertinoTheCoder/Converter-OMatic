import {MAX_FILES,MAX_NODES,blankGraph,checkFiles,connectProblem,defaults,groups,normalizeGraph,order,starters,tools,typeNames,validate} from '/workflow-core.mjs';

const W=202,PORT_Y=31,STEP=240,SIDE=262,DRAFT='converter-workflow-draft',OWNER='converter-workflow-run';
const paths={
 input:'<path d="M4 5a2 2 0 0 1 2-2h7l5 5v11a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z"/><path d="M8 13h6m-2.5-2.5L14 13l-2.5 2.5"/>',
 output:'<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3"/>',
 convert:'<path d="m2 9 3-3 3 3"/><path d="M13 18H7a2 2 0 0 1-2-2V6m17 9-3 3-3-3"/><path d="M11 6h6a2 2 0 0 1 2 2v10"/>',
 codec:'<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m10 9 5 3-5 3z"/>',
 compress:'<path d="M4 14h6v6m10-10h-6V4m0 6 7-7M3 21l7-7"/>',
 trim:'<circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M8.2 8.2 21 21M14 10l7-7M8.2 15.8 12 12"/>',
 merge:'<rect x="3" y="4" width="13" height="13" rx="2"/><path d="M8 21h11a2 2 0 0 0 2-2V8M8 10h4m-2-2v4"/>',
 extract:'<path d="M2 10v3m4-7v11m4-14v18m4-13v7m4-10v13m4-8v3"/>',
 clean:'<path d="M3 11v2m4-6v10m5-14v18m5-15v12m4-7v2"/>',
 upscale:'<rect x="3" y="3" width="18" height="18" rx="3"/><path d="m8 16 8-8m-5 0h5v5"/>',
 gif:'<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M7 3v18M17 3v18M3 12h18M3 7.5h4m-4 9h4m10-9h4m-4 9h4"/>',
 inspect:'<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5M10.5 10v3m0-5v.1"/>',
 undo:'<path d="M9 14 4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/>',redo:'<path d="m15 14 5-5-5-5"/><path d="M20 9H10a6 6 0 0 0 0 12h3"/>',
 plus:'<path d="M12 5v14M5 12h14"/>',minus:'<path d="M5 12h14"/>',fit:'<path d="M8 3H5a2 2 0 0 0-2 2v3m13-5h3a2 2 0 0 1 2 2v3M8 21H5a2 2 0 0 1-2-2v-3m13 5h3a2 2 0 0 0 2-2v-3"/>',
 close:'<path d="M6 6l12 12M18 6 6 18"/>',pen:'<path d="M4 20h4L19 9l-4-4L4 16zM13 7l4 4"/>',bin:'<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',
 check:'<path d="m5 12 5 5 9-10"/>',alert:'<path d="M12 7v6m0 4v.1"/>',up:'<path d="m6 15 6-6 6 6"/>',down:'<path d="m6 9 6 6 6-6"/>',copy:'<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>'
};
const icon=name=>'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+paths[name]+'</svg>';
const make=(tag,cls,text)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(text!=null)e.textContent=text;return e;};
const button=(cls,label,fn,glyph)=>{const b=make('button',cls);b.type='button';if(glyph){b.innerHTML=icon(glyph);b.setAttribute('aria-label',label);b.title=label;}else b.textContent=label;b.onclick=fn;return b;};
const size=n=>!Number.isFinite(n)?'':n>=1048576?(n/1048576).toFixed(2)+' mb':(n/1024).toFixed(1)+' kb';
const plural=(n,word)=>n+' '+word+(n===1?'':'s');
const copy=value=>JSON.parse(JSON.stringify(value));

const css=`
#layout:has(#workflow-tool:not([hidden])) main{max-width:none;padding:32px clamp(18px,2.5vw,40px)}
#layout:has(#workflow-tool:not([hidden])) .content{grid-template-columns:minmax(0,1fr)}
#layout:has(#workflow-tool:not([hidden])) .history{display:none}
#layout:has(#workflow-tool:not([hidden])) .intro{margin-bottom:20px}
#workflow-tool [hidden],#workflow-page [hidden]{display:none!important}
#workflow-tool svg,#workflow-page svg{width:17px;height:17px;display:block}
.fx-bar{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:12px;position:relative}
.fx-name{flex:1 1 180px;max-width:340px;min-width:0;background:transparent;border:1px solid transparent;border-radius:9px;color:#f2f7f3;font-weight:750;font-size:17px;padding:7px 10px;transition:background .15s,border-color .15s}
.fx-name:hover,.fx-name:focus{background:#0b100d;border-color:#3a4a42}
.fx-dirty{font-size:12px;color:var(--muted);margin-right:auto;white-space:nowrap}
.fx-bar .secondary,.fx-bar .primary{padding:8px 13px;font-size:14px}
.fx-icon{display:inline-grid;place-items:center;width:34px;height:34px;padding:0;border-radius:8px;border:1px solid transparent;background:transparent;color:#bccac1;transition:background .15s,color .15s}
.fx-icon:hover:not(:disabled){background:#25331c;color:var(--lime)}.fx-icon:disabled{opacity:.35;cursor:not-allowed}
.fx-menu{position:absolute;top:calc(100% + 6px);right:0;z-index:12;width:min(360px,100%);max-height:420px;overflow:auto;background:#18211c;border:1px solid #44564c;border-radius:12px;box-shadow:0 18px 40px #0009;padding:8px;animation:fx-rise .18s cubic-bezier(.2,.8,.3,1)}
.fx-menu h3{font-size:12px;color:#97a69d;margin:8px 8px 4px;font-weight:700}.fx-menu p{font-size:13px;padding:2px 8px 8px}
.fx-row{display:flex;align-items:center;gap:2px;border-radius:8px}.fx-row:hover,.fx-row:focus-within{background:#28332d}
.fx-row>button:first-child{flex:1;min-width:0;text-align:left;background:none;border:0;color:#f2f7f3;padding:8px;border-radius:8px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.fx-row[aria-current=true]>button:first-child{color:var(--lime)}
.fx-editor{position:relative;display:grid;grid-template-columns:172px minmax(0,1fr);height:clamp(400px,calc(100vh - 460px),720px);border:1px solid var(--line);border-radius:14px;overflow:hidden;background:var(--panel)}
.fx-palette{overflow:auto;padding:8px 10px 14px;border-right:1px solid var(--line)}
.fx-palette h3{font-size:12px;color:#8a998f;font-weight:700;margin:12px 6px 4px}
.fx-tool{display:flex;align-items:center;gap:10px;width:100%;padding:8px;border:1px solid transparent;border-radius:9px;background:none;color:#d7e0da;font-size:14px;font-weight:600;text-align:left;cursor:grab;touch-action:none;transition:background .15s,color .15s}
.fx-tool:hover{background:#212b26;color:#fff}.fx-tool:active{cursor:grabbing}.fx-tool svg{color:var(--lime);flex:none}.fx-tool:disabled{opacity:.45;cursor:not-allowed}
.fx-ghost{position:fixed;z-index:60;pointer-events:none;width:180px;left:0;top:0;background:#212b26;border:1px solid var(--lime);box-shadow:0 14px 30px #0009}
.fx-canvas{position:relative;overflow:hidden;background-color:#0b100d;background-image:radial-gradient(#2b373194 1.2px,transparent 1.3px);cursor:grab;touch-action:none;outline-offset:-3px!important}
.fx-canvas.panning{cursor:grabbing}.fx-canvas.over{box-shadow:inset 0 0 0 2px var(--lime)}
.fx-world{position:absolute;left:0;top:0;transform-origin:0 0}.fx-world.glide{transition:transform .32s cubic-bezier(.25,.8,.3,1)}
.fx-wires{position:absolute;left:0;top:0;width:1px;height:1px;overflow:visible}
#workflow-tool .fx-wires{width:1px;height:1px}
.fx-wire{fill:none;stroke:#64796d;stroke-width:2;transition:stroke .2s;pointer-events:none}
.fx-hit{fill:none;stroke:transparent;stroke-width:18;cursor:pointer;pointer-events:stroke}
.fx-hit:hover+.fx-wire{stroke:#a9bab0}.fx-wire.selected{stroke:var(--lime);stroke-width:2.5}.fx-wire.bad{stroke:var(--red);stroke-dasharray:6 5}
.fx-wire.drop{stroke:var(--lime);stroke-width:4}.fx-wire.sent{stroke:#88b753}.fx-wire.flow{stroke:var(--lime);stroke-dasharray:7 7;animation:fx-flow .7s linear infinite}
.fx-wire.live{stroke:var(--lime);stroke-dasharray:5 5}
@keyframes fx-flow{to{stroke-dashoffset:-14}}@keyframes fx-rise{from{opacity:0;transform:translateY(-5px)}}@keyframes fx-in{from{opacity:0;scale:.94}}
.fx-node{position:absolute;left:0;top:0;width:${W}px;background:#1a231e;border:1px solid #3a4a42;border-radius:12px;padding:11px 12px 12px 14px;cursor:grab;transition:border-color .18s,box-shadow .18s,opacity .18s;animation:fx-in .2s cubic-bezier(.2,.8,.3,1)}
.fx-node:hover{border-color:#64796d}.fx-node.selected{border-color:var(--lime);box-shadow:0 0 0 1px var(--lime),0 10px 24px #0006}
.fx-node.dragging{cursor:grabbing;box-shadow:0 0 0 1px var(--lime),0 18px 34px #0009;z-index:4}
.fx-node.muted{opacity:.38}.fx-node.target{border-color:var(--lime)}
.fx-head{display:flex;align-items:center;gap:9px;height:38px}.fx-badge{display:grid;place-items:center;width:32px;height:32px;border-radius:8px;background:#25331c;color:var(--lime);flex:none}
.fx-title{min-width:0;flex:1;line-height:1.25}.fx-title strong{display:block;font-size:14px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.fx-title span{display:block;font-size:12px;color:var(--muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.fx-mark{width:20px;height:20px;border-radius:50%;display:grid;place-items:center;flex:none;background:#4b2e37;color:var(--red)}.fx-head .fx-mark svg{width:14px!important;height:14px!important;stroke-width:2.6}
:is(.fx-node,.fx-step)[data-state=done] .fx-mark{background:var(--lime);color:#192111}
.fx-port{position:absolute;top:${PORT_Y-13}px;width:26px;height:26px;padding:0;border:0;background:none;display:grid;place-items:center;cursor:crosshair;touch-action:none}
.fx-port:before{content:'';width:12px;height:12px;border-radius:50%;background:#0b100d;border:2px solid #84988c;transition:transform .15s,background .15s,border-color .15s}
.fx-port:hover:before,.fx-node.target .fx-port.in:before{transform:scale(1.35);border-color:var(--lime);background:var(--lime)}.fx-port.linked:before{border-color:var(--lime)}
.fx-port.in{left:-14px}.fx-port.out{right:-14px}
.fx-run{margin-top:7px;font-size:12px;color:var(--muted)}.fx-run span{display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.fx-run .bar{height:4px;background:#28332d;border-radius:4px;overflow:hidden;margin-top:5px}.fx-run i{display:block;height:100%;width:0;background:var(--lime);transition:width .4s cubic-bezier(.3,.7,.3,1)}
.fx-run i.wait{width:35%!important;animation:download-wait 1.4s ease-in-out infinite}
:is(.fx-node,.fx-step)[data-state=running]{border-color:var(--lime)}:is(.fx-node,.fx-step)[data-state=error],:is(.fx-node,.fx-step)[data-state=partial]{border-color:var(--red)}:is(.fx-node,.fx-step)[data-state=error] .bar i{background:var(--red)}
:is(.fx-node,.fx-step)[data-state=skipped],:is(.fx-node,.fx-step)[data-state=cancelled]{opacity:.6}:is(.fx-node,.fx-step)[data-state=error] .fx-run span,:is(.fx-node,.fx-step)[data-state=partial] .fx-run span{color:var(--red)}
.fx-cut{position:absolute;width:26px;height:26px;margin:-13px;border-radius:50%;border:1px solid var(--lime);background:#0b100d;color:var(--lime);display:grid;place-items:center;padding:0;z-index:3}#workflow-tool .fx-cut svg{width:13px;height:13px}
.fx-zoom{position:absolute;left:10px;bottom:10px;display:flex;gap:2px;background:#151c18e8;border:1px solid var(--line);border-radius:10px;padding:3px;cursor:default}
.fx-zoom output{min-width:46px;text-align:center;font-size:12px;color:var(--muted);align-self:center;font-variant-numeric:tabular-nums}
.fx-note{position:absolute;left:184px;bottom:10px;max-width:min(380px,calc(100% - 200px));background:#151c18e8;border:1px solid var(--line);border-radius:10px;padding:8px 11px;font-size:13px;color:#d7e0da;pointer-events:none;transition:opacity .2s}
.fx-note:empty{opacity:0}.fx-note.error{color:var(--red);border-color:#63414a}
.fx-side{position:absolute;right:0;top:0;bottom:0;width:${SIDE}px;overflow:auto;padding:16px;background:var(--panel);border-left:1px solid var(--line);z-index:6;transition:transform .26s cubic-bezier(.25,.8,.3,1),visibility .26s}.fx-side.away{transform:translateX(100%);visibility:hidden}.fx-side .field{margin-top:14px;font-size:14px}.fx-side .field>span{font-size:13px;font-weight:700;color:#d7e0da;display:flex;justify-content:space-between}.fx-side output{color:var(--lime);font-variant-numeric:tabular-nums}
.fx-side .hint{margin-top:10px}.fx-side h3{font-size:13px;margin:20px 0 4px}.fx-side-head{display:flex;align-items:center;gap:10px}.fx-side-head h2{flex:1;font-size:15px;line-height:1.25}
.fx-issues{list-style:none;margin:12px 0 0;padding:0;font-size:13px;color:var(--red)}.fx-issues li+li{margin-top:5px}.fx-issues button{background:none;border:0;padding:0;color:inherit;text-align:left;text-decoration:underline;text-underline-offset:3px}
.fx-link{display:flex;align-items:center;justify-content:space-between;font-size:14px;color:#d7e0da}
.fx-side .field input[aria-invalid=true]{border-color:var(--red)}
.fx-lower{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px;margin-top:16px;align-items:start}.fx-lower .section{margin:0}
.fx-drop{min-height:92px;padding:16px}.fx-files{list-style:none;margin:10px 0 0;padding:0;max-height:300px;overflow:auto}.fx-files li{display:flex;align-items:center;gap:8px;padding:9px 0;border-top:1px solid var(--line)}.fx-files li:first-child{border-top:0}
.fx-file{flex:1;min-width:0}.fx-file strong{display:block;font-size:14px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.fx-files a{background:#28332d;color:#eee;border-radius:7px;padding:7px 11px;text-decoration:none;font-size:13px}
.fx-go{display:flex;align-items:center;gap:10px;flex-wrap:wrap}.fx-go .hint{flex:1;min-width:140px}
.fx-dialog{border:1px solid #44564c;border-radius:14px;background:#18211c;color:#f2f7f3;padding:22px;width:min(400px,calc(100vw - 32px))}.fx-dialog::backdrop{background:#070a08b8}.fx-dialog[open]{animation:fx-rise .18s cubic-bezier(.2,.8,.3,1)}.fx-dialog p{margin-top:6px;font-size:14px}.fx-dialog .actions{justify-content:flex-end}.fx-dialog .field{margin-top:14px}
#workflow-page .fx-lower{grid-template-columns:repeat(auto-fit,minmax(min(100%,300px),1fr))}
.fx-steps{list-style:none;margin:0;padding:0;display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,205px),1fr));gap:10px}
.fx-step{min-width:0;background:#1a231e;border:1px solid #3a4a42;border-radius:12px;padding:11px 12px 12px;transition:border-color .18s,opacity .18s}
.fx-from{margin-top:7px;font-size:12px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.fx-edit{display:inline-flex;align-items:center;gap:8px;padding:8px 13px;font-size:14px}
#workflow-page .fx-issues{margin-bottom:12px}#workflow-page .fx-stale{margin-bottom:12px}
@media(max-width:900px){.fx-editor{display:block;height:auto}.fx-palette{display:flex;gap:4px;border-right:0;border-bottom:1px solid var(--line);padding:8px}.fx-palette h3{display:none}.fx-tool{width:auto;white-space:nowrap;touch-action:pan-x}.fx-canvas{height:min(60vh,460px)}.fx-side{position:static;width:auto;border-left:0;border-top:1px solid var(--line);transform:none;transition:none}.fx-side.away{display:none}.fx-lower{grid-template-columns:minmax(0,1fr)}.fx-note{left:10px;max-width:calc(100% - 20px);bottom:62px}}
`;

async function api(path,{method='GET',body}={}){
 let response;
 try{response=await fetch(path,{method,headers:method==='GET'?{}:{'X-Converter':'1',...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined});}
 catch{throw Object.assign(new Error('the local app is not responding'),{offline:true});}
 let data;try{data=await response.json();}catch{throw new Error('the local app returned an invalid response');}
 if(!response.ok)throw Object.assign(new Error(data.error||'the request failed'),{status:response.status});
 return data;
}

const runnerHtml='<div class="fx-lower"><section class="section" aria-label="workflow files"><div class="section-title"><h2>your files</h2><button type="button" class="link-button" data-clear hidden>clear all</button></div><div class="drop fx-drop"><input type="file" multiple tabindex="-1" aria-hidden="true"><strong>drop files here</strong><p>or <button type="button" data-browse>browse your computer</button></p><span class="hint">up to '+MAX_FILES+' files. originals are never changed.</span></div><ul class="fx-files" data-files></ul></section>'+
  '<section class="section" aria-label="run workflow"><div class="section-title"><h2>run</h2><button type="button" class="link-button" data-zip hidden>save all as zip</button></div><div class="fx-go"><button type="button" class="primary" data-run>run workflow</button><button type="button" class="danger" data-cancel hidden>cancel</button><span class="hint" data-why role="status"></span></div><div class="progress download-progress" role="progressbar" aria-label="workflow progress" aria-valuemin="0" aria-valuemax="100" hidden><span></span></div><ul class="fx-files" data-errors></ul><p class="hint" data-old hidden>results from your last run</p><ul class="fx-files" data-results></ul></section></div>';
// Files, running and results. The builder and every workflow page own one, so a run always stays with the place that started it.
const runners=[];
function createRunner(root,ctx,{recordHistory,saveOutput}){
 const q=s=>root.querySelector(s);
 let files=[],run=null,polling=false,starting=false,recorded=new Set(),made=[];
 const locked=()=>starting||run?.state==='running';
 // A finished run describes the old graph, so its marks go away once the graph changes.
 function clear(){if(run&&!locked()){run=null;renderRun();}}
 function lockChanged(){ctx.busy?.(locked());for(const r of runners)if(r!==self)r.renderFiles();}

 // ---- files
 const picker=q('[type=file]'),drop=q('.fx-drop'),fileList=q('[data-files]');
 q('[data-browse]').onclick=()=>picker.click();picker.onchange=()=>{addFiles([...picker.files]);picker.value='';};
 let depth=0;
 root.addEventListener('dragenter',e=>{if(e.dataTransfer?.types.includes('Files')){e.preventDefault();depth++;drop.classList.add('drag');}});
 root.addEventListener('dragover',e=>{if(e.dataTransfer?.types.includes('Files'))e.preventDefault();});
 root.addEventListener('dragleave',()=>{if(depth&&!--depth)drop.classList.remove('drag');});
 root.addEventListener('drop',e=>{if(!e.dataTransfer?.files.length)return;e.preventDefault();depth=0;drop.classList.remove('drag');addFiles([...e.dataTransfer.files]);});
 q('[data-clear]').onclick=()=>{if(locked())return;for(const f of files)f.xhr?.abort();files=[];filesChanged();};
 function filesChanged(){clear();ctx.render();}
 function addFiles(added){
  if(locked()){ctx.say('wait for the running workflow to finish before adding files',true);return;}
  const room=MAX_FILES-files.length;if(added.length>room)ctx.say('only the first '+MAX_FILES+' files were kept',true);
  files.push(...added.slice(0,room).map(file=>({file,name:file.name,size:file.size,state:'waiting',progress:0})));filesChanged();pump();
 }
 // Two uploads at a time keep the app responsive with long lists.
 function pump(){while(files.filter(f=>f.state==='uploading').length<2){const f=files.find(x=>x.state==='waiting');if(!f)return;upload(f);}}
 function upload(f){
  f.state='uploading';const xhr=f.xhr=new XMLHttpRequest();
  const finish=(state,error='')=>{f.state=state;f.error=error;f.xhr=null;if(state==='ready')f.file=null;renderFiles();ctx.progress();pump();};
  xhr.open('POST','/api/jobs');xhr.setRequestHeader('X-Converter','1');xhr.setRequestHeader('X-Filename',encodeURIComponent(f.name));
  xhr.upload.onprogress=e=>{if(e.lengthComputable){f.progress=Math.round(e.loaded/e.total*100);updateRow(f);}};
  xhr.onload=()=>{let data;try{data=JSON.parse(xhr.responseText);}catch{}if(xhr.status===201&&data){f.id=data.id;f.kind=data.kind;f.duration=data.duration;finish('ready');}else finish('error',data?.error||'could not read this file');};
  xhr.onerror=()=>finish('error','the local app is not responding');xhr.onabort=()=>pump();xhr.send(f.file);
 }
 const ready=()=>files.filter(f=>f.state==='ready');
 function updateRow(f){const s=f.row?.querySelector('.status');if(s)s.textContent='adding · '+f.progress+'%';}
 function renderFiles(){
  const list=ready(),issues=ctx.issues(),problems=issues.length?[]:checkFiles(ctx.graph(),list),focus=document.activeElement?.dataset?.act;
  q('[data-clear]').hidden=!files.length||locked();
  fileList.replaceChildren(...files.map((f,i)=>{
   const li=make('li'),body=make('div','fx-file'),title=make('strong','',f.name),bad=problems.find(p=>p.file===list.indexOf(f)&&f.state==='ready');title.title=f.name;f.row=li;
   const status=make('div','status'+(f.state==='error'||bad?' error':''),f.state==='ready'?(bad?bad.message:typeNames[f.kind]+' · '+size(f.size)+(f.duration>0&&f.kind!=='image'?' · '+f.duration.toFixed(1)+' s':'')):f.state==='uploading'?'adding · '+f.progress+'%':f.state==='error'?f.error:'waiting');
   body.append(title,status);li.append(body);
   if(!locked()){
    const act=(what,label,glyph,fn,off)=>{const b=button('fx-icon',label+' '+f.name,fn,glyph);b.dataset.act=what+i;b.disabled=!!off;li.append(b);};
    if(files.length>1){const move=d=>{files.splice(i+d,0,files.splice(i,1)[0]);filesChanged();fileList.querySelector('[data-act="'+(d<0?'up':'down')+(i+d)+'"]')?.focus();};act('up','move up','up',()=>move(-1),i===0);act('down','move down','down',()=>move(1),i===files.length-1);}
    act('remove','remove','close',()=>{f.xhr?.abort();files.splice(i,1);filesChanged();pump();});
   }
   return li;
  }));
  if(focus)fileList.querySelector('[data-act="'+focus+'"]')?.focus();
  const blocked=problems.find(p=>p.file===undefined),usable=list.length&&!list.every((f,i)=>problems.some(p=>p.file===i));
  const other=runners.find(r=>r!==self&&r.locked());
  const why=issues.length?issues[0].message:other?'"'+(other.name()||'the workflow in the builder')+'" is still running. wait for it to finish or cancel it there.':!files.length?'add one or more files to run this workflow.':files.some(f=>['waiting','uploading'].includes(f.state))?'adding your files…':!list.length?'none of these files can be used.':blocked?blocked.message:'';
  q('[data-run]').disabled=locked()||!!why;q('[data-run]').textContent=list.length>1?'run on '+list.length+' files':'run workflow';
  if(!locked()&&!run)q('[data-why]').textContent=why||(usable?problems.length?'some files do not fit every step and will be reported.':'ready to run on '+plural(list.length,'file')+'.':'these files do not fit this workflow.');
 }

 // ---- running
 q('[data-run]').onclick=async()=>{
  if(locked())return;
  ctx.before?.();if(ctx.issues().length){clear();ctx.render();return;}
  starting=true;run=null;made=[];ctx.render();lockChanged();q('[data-old]').hidden=q('[data-zip]').hidden=true;q('[data-why]').textContent='starting…';q('[data-errors]').replaceChildren();q('[data-results]').replaceChildren();
  try{const next=await api('/api/workflow-runs',{method:'POST',body:{name:ctx.name(),graph:ctx.graph(),files:ready().map(f=>f.id)}});starting=false;run=next;try{localStorage.setItem(OWNER,JSON.stringify({run:next.id,owner:ctx.owner}));}catch{}ctx.started?.();ctx.render();renderRun();ctx.fit?.();poll();}
  catch(e){starting=false;ctx.render();lockChanged();q('[data-why]').textContent=e.message;ctx.say(e.message,true);}
 };
 q('[data-cancel]').onclick=async()=>{const b=q('[data-cancel]');b.disabled=true;q('[data-why]').textContent='cancelling…';try{await api('/api/workflow-runs/'+run.id+'/cancel',{method:'POST'});}catch(e){ctx.say(e.message,true);b.disabled=false;}};
 async function poll(){
  if(polling)return;polling=true;let misses=0;
  try{
   while(run?.state==='running'){
    await new Promise(r=>setTimeout(r,300));
    try{const id=run.id,next=await api('/api/workflow-runs/'+id);if(run?.id!==id)break;run={...next,graph:run.graph};misses=0;}
    catch(e){if(!e.offline||++misses>=10){run={...run,state:'error',errors:[...run.errors,{message:e.offline?'the local app stopped responding. restart it and run the workflow again':e.message}]};}}
    if(run.state==='running'){ctx.progress();renderRun();}
   }
  }finally{polling=false;}
  ctx.render();renderRun();ctx.fit?.();lockChanged();
 }
 function renderRun(){
  if(run)root.dataset.outcome=run.state;else delete root.dataset.outcome;
  const active=run?.state==='running',progress=q('[role=progressbar]');
  q('[data-run]').hidden=active;q('[data-cancel]').hidden=!active;q('[data-cancel]').disabled=!!run?.cancelling;
  progress.hidden=!active;progress.setAttribute('aria-valuenow',String(run?.progress??0));progress.firstChild.style.width=(run?.progress??0)+'%';
  // Finished files stay available after an edit, but are labelled so they are not mistaken for new ones.
  q('[data-old]').hidden=!!run||!made.length;q('[data-zip]').hidden=active||made.length<2;
  if(!run){q('[data-errors]').replaceChildren();return;}
  made=run.results.map(r=>r.id);
  const count=plural(run.results.length,'result');
  q('[data-why]').textContent=active?(run.cancelling?'cancelling…':'running · '+run.progress+'%'):run.state==='done'?'finished. '+count+' ready.':run.state==='partial'?'finished with problems. '+count+' ready.':run.state==='cancelled'?'cancelled.'+(run.results.length?' '+count+' finished before that.':' nothing was saved.'):'the workflow could not finish.';
  const errors=q('[data-errors]');
  if(errors.childElementCount!==run.errors.length)errors.replaceChildren(...run.errors.map(e=>{const li=make('li'),body=make('div','fx-file');body.append(make('strong','',e.file||e.tool||'workflow'),make('div','status error',(e.file?e.tool+': ':'')+e.message));li.append(body);return li;}));
  const results=q('[data-results]');
  for(const r of run.results.slice(results.childElementCount)){
   const li=make('li'),body=make('div','fx-file'),title=make('strong','',r.outputName),status=make('div','status'+(r.saveError?' error':' done'),size(r.outputSize)+(r.savedPath?' · saved to '+r.savedPath:'')+(r.saveError?' · '+r.saveError:''));title.title=r.outputName;
   const a=make('a','','save');a.href='/api/jobs/'+r.id+'/file';a.download=r.outputName;a.setAttribute('aria-label','save '+r.outputName);a.onclick=event=>saveOutput?.(event,r.id,status);
   body.append(title,status);li.append(body,a);results.append(li);if(!recorded.has(r.id)){recorded.add(r.id);recordHistory(r);}
  }
  q('[data-zip]').hidden=active||made.length<2;
 }
 q('[data-zip]').onclick=async()=>{
  const b=q('[data-zip]');b.disabled=true;
  try{
   const r=await fetch('/api/zip',{method:'POST',headers:{'X-Converter':'1','Content-Type':'application/json'},body:JSON.stringify({ids:made})});
   if(!r.ok)throw new Error((await r.json()).error);
   const where=decodeURIComponent(r.headers.get('x-saved-path')||'');
   if(where){await r.body?.cancel();q('[data-why]').textContent='saved to '+where;}
   else{const url=URL.createObjectURL(await r.blob()),a=make('a');a.href=url;a.download='workflow-results.zip';a.click();setTimeout(()=>URL.revokeObjectURL(url),60000);}
  }catch(e){ctx.say(e.message,true);q('[data-why]').textContent=e.message;}finally{b.disabled=false;}
 };

 const self={locked,clear,renderFiles,name:ctx.name,get run(){return run;},get count(){return files.length;},
  adopt(live){run=live;ctx.render();renderRun();lockChanged();poll();},
  drop(){for(const f of files)f.xhr?.abort();files=[];runners.splice(runners.indexOf(self),1);}};
 runners.push(self);return self;
}
// Shows the live state of one step, on the canvas and on a workflow page.
function paintLive(el,live,bad=false){
 const mark=el.querySelector('.fx-mark'),want=live?.state==='done'?'check':(live?['error','partial'].includes(live.state):bad)?'alert':'';
 mark.hidden=!want;if(want&&mark.dataset.icon!==want){mark.innerHTML=icon(want);mark.dataset.icon=want;}
 if(live)el.dataset.state=live.state;else delete el.dataset.state;
 const status=el.querySelector('.fx-run');status.hidden=!live;
 if(live){
  const counted=live.total>1?live.finished+(live.state==='running'?1:0)+' of '+live.total+' · ':'';
  const text=live.state==='running'?counted+(live.stage||'working')+(live.waiting?'':' · '+live.progress+'%'):live.state==='done'?(live.total>1?live.total+' files done':'done'):live.state==='partial'?live.failed+' of '+live.total+' failed':live.state==='error'?live.error:live.state==='skipped'?'nothing to do':live.state;
  status.firstChild.textContent=text;status.firstChild.title=live.error||text;status.querySelector('.bar').hidden=['skipped','cancelled'].includes(live.state);
  const fill=status.querySelector('i');fill.style.width=live.progress+'%';fill.classList.toggle('wait',live.waiting);
 }
}
const headHtml=type=>'<div class="fx-head"><span class="fx-badge">'+icon(tools[type].icon)+'</span><div class="fx-title"><strong></strong><span></span></div><span class="fx-mark" hidden></span></div><div class="fx-run" hidden><span></span><div class="bar"><i></i></div></div>';

export function initWorkflows({mount,pages:pageMount,recordHistory=()=>{},saveOutput,onList=()=>{},onBusy=()=>{},go=()=>{}}={}){
 const style=make('style');style.textContent=css;document.head.append(style);
 mount.innerHTML='<div class="fx-bar"><input class="fx-name" aria-label="workflow name" maxlength="80" spellcheck="false" placeholder="name this workflow"><span class="fx-dirty" role="status"></span></div>'+
  '<div class="fx-editor"><div class="fx-palette" role="group" aria-label="tools to add"></div><div class="fx-canvas" tabindex="0" role="region" aria-label="workflow canvas. use the arrow keys to move a selected node and delete to remove it"><div class="fx-world"><svg class="fx-wires" aria-hidden="true"></svg></div><p class="fx-note" role="status"></p><div class="fx-zoom"></div></div><aside class="fx-side" aria-label="node settings"></aside></div>'+
  runnerHtml+
  '<dialog class="fx-dialog"><form method="dialog"><h2></h2><p></p><label class="field" hidden><input maxlength="80" aria-label="workflow name"></label><p class="error-text" role="alert"></p><div class="actions"><button type="button" class="secondary" data-no>cancel</button><button class="primary" data-yes></button></div></form></dialog>';
 const q=s=>mount.querySelector(s),bar=q('.fx-bar'),nameBox=q('.fx-name'),canvas=q('.fx-canvas'),world=q('.fx-world'),wires=q('.fx-wires'),side=q('.fx-side'),note=q('.fx-note'),dialog=q('dialog');
 let graph=blankGraph(),name='',savedId=null,savedText='',saved=[],issues=[],selected=null,view={x:0,y:0,k:1},shown=false;
 let stack=[JSON.stringify(graph)],at=0,noteTimer;
 const els=new Map(),edgeKey=e=>e.from+'>'+e.to,node=id=>graph.nodes.find(n=>n.id===id);
 const runner=createRunner(mount,{owner:'builder',graph:()=>graph,name:()=>nameBox.value.trim(),issues:()=>issues,say:(...a)=>say(...a),render:()=>render(),progress:()=>{drawNodes();drawWires();},started:()=>{selected=null;},fit:()=>fit(),busy:on=>onBusy('',on)},{recordHistory,saveOutput}),locked=runner.locked,clearMarks=runner.clear;
 const reduced=()=>matchMedia('(prefers-reduced-motion:reduce)').matches;

 function say(text,error=false){clearTimeout(noteTimer);note.textContent=text;note.classList.toggle('error',error);if(text)noteTimer=setTimeout(()=>{note.textContent='';},error?6000:3500);}
 function ask({title,text='',value,yes,danger=false,action}){
  return new Promise(resolve=>{
   const field=dialog.querySelector('.field'),input=field.querySelector('input'),problem=dialog.querySelector('.error-text'),ok=dialog.querySelector('[data-yes]');
   dialog.querySelector('h2').textContent=title;dialog.querySelector('p').textContent=text;problem.textContent='';
   field.hidden=value===undefined;input.value=value??'';ok.textContent=yes;ok.className=danger?'danger':'primary';ok.disabled=false;
   let answer=false;
   dialog.querySelector('form').onsubmit=async event=>{
    event.preventDefault();ok.disabled=true;problem.textContent='';
    try{if(action)await action(input.value.trim());answer=true;dialog.close();}catch(e){problem.textContent=e.message;}finally{ok.disabled=false;}
   };
   dialog.querySelector('[data-no]').onclick=()=>dialog.close();
   dialog.onclose=()=>resolve(answer);
   dialog.showModal();if(value!==undefined)input.select();else dialog.querySelector('[data-no]').focus();
  });
 }

 // ---- editing and history
 const dirty=()=>JSON.stringify(graph)!==savedText;
 function draft(){try{localStorage.setItem(DRAFT,JSON.stringify({graph,name,savedId}));}catch{}}
 function commit(){
  const text=JSON.stringify(graph);
  if(text!==stack[at]){stack=stack.slice(Math.max(0,at-98),at+1);stack.push(text);at=stack.length-1;}
  draft();
 }
 function change(work){if(locked())return;clearMarks();work();commit();render();}
 function step(by){if(locked()||!stack[at+by])return;clearMarks();at+=by;graph=JSON.parse(stack[at]);if(selected&&!stillThere(selected))selected=null;draft();render();}
 const untouched=()=>!graph.nodes.some(n=>!['input','output'].includes(n.type));
 const stillThere=s=>s.node?!!node(s.node):graph.edges.some(e=>edgeKey(e)===s.edge);
 function setGraph(next,{title='',id=null,keepText=true}={}){
  graph=normalizeGraph(next);sideFor='';name=title;savedId=id;savedText=keepText?JSON.stringify(graph):'';stack=[JSON.stringify(graph)];at=0;selected=null;nameBox.value=name;
  clearMarks();
  draft();render();fit(false);
 }
 const freshId=()=>{let n=1;while(node('n'+n))n++;return 'n'+n;};
 const overlaps=(x,y,except)=>graph.nodes.some(n=>n.id!==except&&Math.abs(n.x-x)<W+16&&Math.abs(n.y-y)<96);
 function newNode(type,x,y){const n={id:freshId(),type,x:Math.round(x/10)*10,y:Math.round(y/10)*10,params:defaults(type)};graph.nodes.push(n);return n;}
 function connect(from,to){
  const target=node(to),problem=connectProblem(graph,from,to);
  if(problem)return problem;
  if(!tools[target.type].many)graph.edges=graph.edges.filter(e=>e.to!==to);
  graph.edges.push({from,to});return '';
 }
 function insert(edge,n){
  const trial={nodes:graph.nodes,edges:graph.edges.filter(e=>e!==edge)};
  const problem=connectProblem(trial,edge.from,n.id)||connectProblem(trial,n.id,edge.to);
  if(problem)return problem;
  graph.edges=[...trial.edges,{from:edge.from,to:n.id},{from:n.id,to:edge.to}];return '';
 }
 // Make room by moving everything after the new node to the right.
 function shift(n){
  const after=new Set(),walk=id=>{for(const e of graph.edges)if(e.from===id&&!after.has(e.to)){after.add(e.to);walk(e.to);}};walk(n.id);
  const nearest=Math.min(...[...after].map(id=>node(id).x)),by=n.x+STEP-nearest;
  if(after.size&&by>0)for(const id of after)node(id).x+=by;
 }
 const full=type=>{const start=type==='input'&&graph.nodes.find(n=>n.type==='input');if(start){selected={node:start.id};render();say('a workflow has one input files node. connect it to several tools instead',true);return true;}if(graph.nodes.length<MAX_NODES)return false;say('a workflow can have up to '+MAX_NODES+' nodes',true);return true;};
 // A click adds the tool to the chain. The selected node, or the last connected one, comes before it.
 function addTool(type){
  if(locked()||full(type))return;
  let message='';
  change(()=>{
   let from=selected?.node&&node(selected.node);
   if(!from){const start=graph.nodes.find(n=>n.type==='input');from=start;while(from){const e=graph.edges.find(x=>x.from===from.id),next=e&&node(e.to);if(!next||next.type==='output')break;from=next;}}
   if(from?.type==='output'){const e=graph.edges.find(x=>x.to===from.id);from=e?node(e.from):null;}
   const c=toWorld(canvas.clientWidth/2,canvas.clientHeight/2);
   let x=from?from.x+STEP:c.x-W/2,y=from?from.y:c.y-40;
   const next=from?graph.edges.filter(e=>e.from===from.id):[];
   const n=newNode(type,x,y);
   if(from){
    message=next.length===1&&type!=='output'?insert(next[0],n):connect(from.id,n.id);
    if(message&&next.length===1&&type!=='output')message=connect(from.id,n.id);
    if(!message&&type!=='output'&&!graph.edges.some(e=>e.from===n.id)){
     const end=graph.nodes.find(o=>o.type==='output'&&!graph.edges.some(e=>e.to===o.id));
     if(end)connect(n.id,end.id);
    }
    if(!message)shift(n);
   }
   while(overlaps(n.x,n.y,n.id))n.y+=110;
   selected={node:n.id};
  });
  if(message)say(message,true);
  reveal();
 }
 function dropTool(type,clientX,clientY){
  if(full(type))return;
  const p=toWorld(...local(clientX,clientY)),edge=edgeAt(clientX,clientY);
  let message='';
  change(()=>{const n=newNode(type,p.x-W/2,p.y-PORT_Y);if(edge&&type!=='input'&&type!=='output'){message=insert(edge,n);if(!message){const from=node(edge.from);n.x=from.x+STEP;n.y=Math.round((from.y+node(edge.to).y)/20)*10;shift(n);while(overlaps(n.x,n.y,n.id))n.y+=110;}}selected={node:n.id};});
  if(message)say(message,true);
 }
 function removeSelected(){
  if(!selected||locked())return;
  change(()=>{
   if(selected.edge)graph.edges=graph.edges.filter(e=>edgeKey(e)!==selected.edge);
   else{
    const id=selected.node,into=graph.edges.filter(e=>e.to===id),out=graph.edges.filter(e=>e.from===id);
    graph.nodes=graph.nodes.filter(n=>n.id!==id);graph.edges=graph.edges.filter(e=>e.from!==id&&e.to!==id);
    // Close the gap when the neighbours still fit together.
    if(into.length===1)for(const e of out)connect(into[0].from,e.to);
   }
   selected=null;
  });
  canvas.focus({preventScroll:true});
 }
 function duplicate(){
  const from=selected?.node&&node(selected.node);if(!from||locked()||full(from.type))return;
  change(()=>{const n=newNode(from.type,from.x+30,from.y+110);n.params={...from.params};while(overlaps(n.x,n.y,n.id))n.y+=110;selected={node:n.id};});
 }

 // ---- view
 const local=(cx,cy)=>{const r=canvas.getBoundingClientRect();return [cx-r.left,cy-r.top];};
 const toWorld=(x,y)=>({x:(x-view.x)/view.k,y:(y-view.y)/view.k});
 const zoomText=make('output','','100%');
 function place(glide=false){
  world.classList.toggle('glide',glide&&!reduced());
  world.style.transform='translate('+view.x+'px,'+view.y+'px) scale('+view.k+')';
  canvas.style.backgroundSize=22*view.k+'px '+22*view.k+'px';canvas.style.backgroundPosition=view.x+'px '+view.y+'px';
  zoomText.textContent=Math.round(view.k*100)+'%';
 }
 function zoom(k,x=canvas.clientWidth/2,y=canvas.clientHeight/2,glide=true){k=Math.min(1.6,Math.max(.35,k));const p=toWorld(x,y);view={k,x:x-p.x*k,y:y-p.y*k};place(glide);}
 const inset=()=>side.classList.contains('away')||matchMedia('(max-width:900px)').matches?0:SIDE;
 function bounds(){const xs=graph.nodes.map(n=>n.x),ys=graph.nodes.map(n=>n.y);return {x:Math.min(...xs),y:Math.min(...ys),r:Math.max(...xs)+W,b:Math.max(...ys)+105};}
 function fit(glide=true){
  if(!canvas.clientWidth)return;
  if(!graph.nodes.length){view={x:0,y:0,k:1};return place(glide);}
  const b=bounds(),room=canvas.clientWidth-inset(),k=Math.min(1,Math.max(.6,Math.min((room-60)/(b.r-b.x),(canvas.clientHeight-100)/(b.b-b.y))));
  // Text stays readable. A chain that is wider than the canvas starts at its left edge.
  view={k,x:Math.max(30,(room-(b.r-b.x)*k)/2)-b.x*k,y:Math.max(24,(canvas.clientHeight-40-(b.b-b.y)*k)/2)-b.y*k};place(glide);
 }
 // Moves the view only as far as needed to show the selected node beside the panel.
 function reveal(){
  const n=selected?.node&&node(selected.node);if(!n)return;
  const left=n.x*view.k+view.x,top=n.y*view.k+view.y,right=canvas.clientWidth-inset()-24,bottom=canvas.clientHeight-60;
  const dx=left<24?24-left:Math.min(0,right-(left+W*view.k)),dy=top<16?16-top:Math.min(0,bottom-(top+90*view.k));
  if(dx||dy){view.x+=dx;view.y+=dy;place(true);}
 }

 // ---- drawing
 const point=(n,out)=>({x:n.x+(out?W:0),y:n.y+PORT_Y});
 const curve=(a,b)=>{const d=Math.max(42,Math.abs(b.x-a.x)/2);return 'M'+a.x+' '+a.y+' C'+(a.x+d)+' '+a.y+' '+(b.x-d)+' '+b.y+' '+b.x+' '+b.y;};
 const svg=(cls,d)=>{const p=document.createElementNS('http://www.w3.org/2000/svg','path');p.setAttribute('class',cls);if(d)p.setAttribute('d',d);return p;};
 function drawWires(){
  wires.replaceChildren();world.querySelector('.fx-cut')?.remove();
  for(const e of graph.edges){
   const key=edgeKey(e),a=point(node(e.from),true),b=point(node(e.to),false),d=curve(a,b),hit=svg('fx-hit',d);hit.dataset.edge=key;
   const from=runner.run?.nodes[e.from]?.state,to=runner.run?.nodes[e.to]?.state;
   const state=to==='running'?' flow':['done','partial'].includes(from)?' sent':'';
   wires.append(hit,svg('fx-wire'+(selected?.edge===key?' selected':'')+(issues.some(i=>i.edge===key)?' bad':'')+state,d));
   if(selected?.edge===key&&!locked()){const cut=button('fx-cut','remove connection',removeSelected,'close');cut.style.left=(a.x+b.x)/2+'px';cut.style.top=(a.y+b.y)/2+'px';world.append(cut);}
  }
 }
 function drawNode(n){
  const t=tools[n.type];let el=els.get(n.id);
  if(!el||el.dataset.type!==n.type){
   el?.remove();el=make('div','fx-node');el.dataset.node=n.id;el.dataset.type=n.type;el.tabIndex=0;el.setAttribute('role','group');
   el.innerHTML=headHtml(n.type)+(n.type==='input'?'':'<span class="fx-port in" data-port="in"></span>')+(n.type==='output'?'':'<span class="fx-port out" data-port="out"></span>');
   el.querySelector('strong').textContent=t.label;els.set(n.id,el);world.append(el);
  }
  el.style.transform='translate('+n.x+'px,'+n.y+'px)';
  const summary=n.type==='input'&&runner.count?plural(runner.count,'file'):t.summary(n.params),problems=untouched()?[]:issues.filter(i=>i.node===n.id),live=runner.run?.nodes[n.id];
  el.querySelector('.fx-title span').textContent=summary;el.title=problems.map(p=>p.message).join('\n');
  el.classList.toggle('selected',selected?.node===n.id);
  el.querySelector('.in')?.classList.toggle('linked',graph.edges.some(e=>e.to===n.id));el.querySelector('.out')?.classList.toggle('linked',graph.edges.some(e=>e.from===n.id));
  paintLive(el,live,problems.length>0);
  el.setAttribute('aria-label',t.label+', '+summary+(live?', '+live.state:problems.length?', needs attention':''));
 }
 function drawNodes(){for(const [id,el] of els)if(!node(id)){el.remove();els.delete(id);}for(const n of graph.nodes)drawNode(n);}
 function render(){
  issues=validate(graph);drawNodes();drawWires();renderBar();renderSide();runner.renderFiles();
 }
 let undoButton,redoButton,saveButton;
 function renderBar(){
  q('.fx-dirty').textContent=savedId?(dirty()?'unsaved changes':'saved'):'not saved yet';
  undoButton.disabled=locked()||at===0;redoButton.disabled=locked()||at===stack.length-1;saveButton.disabled=!!savedId&&!dirty();
  for(const b of mount.querySelectorAll('.fx-tool'))b.disabled=locked();
 }
 function issueList(items,links){
  const ul=make('ul','fx-issues');
  for(const i of items){const li=make('li');if(links&&i.node)li.append(button('',i.message,()=>{selected=i.edge?{edge:i.edge}:{node:i.node};render();reveal();}));else li.textContent=i.message;ul.append(li);}
  return ul;
 }
 let sideFor='';
 function renderSide(){
  const n=selected?.node&&node(selected.node),key=(n?n.id+n.type:selected?.edge||'none')+locked()+JSON.stringify(graph.edges)+graph.nodes.map(x=>x.id);
  if(n&&key===sideFor){// Typing in a field must not rebuild the panel and lose the cursor.
   for(const f of tools[n.type].fields){
    const row=side.querySelector('[data-field="'+f.key+'"]'),input=row.querySelector('input,select');
    row.hidden=!!f.show&&!f.show(n.params);if(document.activeElement!==input)input.value=n.params[f.key];
    const out=row.querySelector('output');if(out)out.textContent=n.params[f.key]+f.unit;
    if(input.type!=='range')input.setAttribute('aria-invalid',String(issues.some(i=>i.node===n.id&&i.message.includes(f.label))));
   }
   side.querySelector('.fx-issues').replaceWith(issueList(issues.filter(i=>i.node===n.id)));return;
  }
  sideFor=key;side.replaceChildren();side.scrollTop=0;
  side.classList.toggle('away',!selected&&!untouched());
  const head=make('div','fx-side-head');side.append(head);
  if(!n){
   const e=selected?.edge&&graph.edges.find(x=>edgeKey(x)===selected.edge);
   head.append(make('h2','',e?'connection':'how it works'));
   if(e){
    side.append(make('p','hint',tools[node(e.from).type].label+' → '+tools[node(e.to).type].label),issueList(issues.filter(i=>i.edge===selected.edge)));
    if(!locked()){const actions=make('div','actions');actions.append(button('danger','remove connection',removeSelected));side.append(actions);}
   }else{
    side.append(make('p','hint','click a tool to add it to the chain, or drag it onto the canvas. drop it on a line to place it between two nodes.'),make('p','hint','drag from the dot on the right of a node to the next node to connect them.'),make('p','hint','select a node to change its settings.'));
    if(issues.length&&!untouched()){side.append(make('h3','','before you can run'),issueList(issues,true));}
   }
   return;
  }
  const t=tools[n.type],badge=make('span','fx-badge');badge.innerHTML=icon(t.icon);head.append(badge,make('h2','',t.label));
  if(!locked())head.append(button('fx-icon','duplicate node',duplicate,'copy'),button('fx-icon','delete node',removeSelected,'bin'));
  side.append(issueList(issues.filter(i=>i.node===n.id)));
  for(const f of t.fields){
   const row=make('label','field'),label=make('span','',f.label);row.dataset.field=f.key;row.append(label);row.hidden=!!f.show&&!f.show(n.params);
   const input=make(f.type==='select'?'select':'input');
   if(f.type==='select'){
    if(f.groups)for(const [group,values] of Object.entries(f.groups)){const g=make('optgroup');g.label=group;g.append(...values.map(v=>new Option(v,v)));input.append(g);}
    else input.append(...f.options.map(([v,text])=>new Option(text,v)));
   }else{input.type=['number','range'].includes(f.type)?f.type:'text';for(const k of ['min','max','step'])if(f[k]!==undefined&&input.type!=='text')input[k]=f[k];if(f.placeholder)input.placeholder=f.placeholder;if(f.type==='text')input.maxLength=f.max;input.autocomplete='off';}
   input.value=n.params[f.key];input.disabled=locked();
   if(f.unit)label.append(make('output','',n.params[f.key]+f.unit));
   input.oninput=()=>{if(locked())return;clearMarks();n.params[f.key]=input.type==='number'||input.type==='range'?(input.value===''?'':Number(input.value)):input.value;render();};
   input.onchange=commitField;row.append(input);side.append(row);
  }
  if(t.hint)side.append(make('p','hint',t.hint));
  if(n.type!=='output'){
   side.append(make('h3','','goes to'));
   const next=graph.edges.filter(e=>e.from===n.id);
   for(const e of next){const row=make('div','fx-link',tools[node(e.to).type].label);if(!locked())row.append(button('fx-icon','disconnect '+tools[node(e.to).type].label,()=>change(()=>{graph.edges=graph.edges.filter(x=>x!==e);}),'close'));side.append(row);}
   const targets=graph.nodes.filter(o=>!connectProblem(graph,n.id,o.id));
   if(!locked()&&targets.length){
    const row=make('label','field'),pick=make('select');pick.setAttribute('aria-label','connect to another node');
    pick.append(new Option('connect to…',''),...targets.map(o=>new Option(tools[o.type].label+' · '+tools[o.type].summary(o.params),o.id)));
    pick.onchange=()=>{const id=pick.value;if(id)change(()=>connect(n.id,id));};row.append(pick);side.append(row);
   }else if(!next.length)side.append(make('p','hint','nothing yet'));
  }
 }
 function commitField(){commit();renderBar();}

 // ---- pointer input
 function edgeAt(x,y){const key=document.elementsFromPoint(x,y).find(e=>e.dataset?.edge)?.dataset.edge;return graph.edges.find(e=>edgeKey(e)===key);}
 const nodeAt=(x,y)=>document.elementsFromPoint(x,y).map(e=>e.closest?.('.fx-node')).find(e=>e&&world.contains(e))?.dataset.node;
 function track(event,{move,end}){
  const id=event.pointerId,onMove=e=>{if(e.pointerId===id)move(e);},stop=e=>{
   if(e.pointerId!==id)return;
   removeEventListener('pointermove',onMove);removeEventListener('pointerup',stop);removeEventListener('pointercancel',stop);end(e,e.type==='pointercancel');
  };
  addEventListener('pointermove',onMove);addEventListener('pointerup',stop);addEventListener('pointercancel',stop);
 }
 canvas.addEventListener('pointerdown',event=>{
  if(event.button>1||event.target.closest('button,.fx-zoom'))return;
  const el=event.target.closest('.fx-node'),port=event.target.closest('.fx-port'),key=event.target.dataset?.edge;
  world.classList.remove('glide');
  if(port&&!locked()){event.preventDefault();return wire(event,el.dataset.node,port.dataset.port);}
  if(el){event.preventDefault();return dragNode(event,el);}
  if(key){selected={edge:key};render();canvas.focus({preventScroll:true});return;}
  const from={x:event.clientX,y:event.clientY,vx:view.x,vy:view.y};let moved=false;canvas.classList.add('panning');
  track(event,{move:e=>{moved||=Math.hypot(e.clientX-from.x,e.clientY-from.y)>4;view.x=from.vx+e.clientX-from.x;view.y=from.vy+e.clientY-from.y;place();},
   end:()=>{canvas.classList.remove('panning');if(!moved&&selected){selected=null;render();}}});
 });
 function dragNode(event,el){
  const n=node(el.dataset.node),from={x:event.clientX,y:event.clientY,nx:n.x,ny:n.y};let moved=false;
  selected={node:n.id};render();el.focus({preventScroll:true});
  if(locked()){reveal();return;}
  track(event,{move:e=>{
   if(!moved&&Math.hypot(e.clientX-from.x,e.clientY-from.y)<4)return;
   moved=true;el.classList.add('dragging');n.x=Math.round((from.nx+(e.clientX-from.x)/view.k)/10)*10;n.y=Math.round((from.ny+(e.clientY-from.y)/view.k)/10)*10;
   el.style.transform='translate('+n.x+'px,'+n.y+'px)';drawWires();
  },end:()=>{el.classList.remove('dragging');if(moved){commit();renderBar();}else reveal();}});
 }
 function wire(event,id,side){
  let start=id,fromOut=side==='out',detached=null;
  // Pulling on a connected input picks that line up again.
  if(!fromOut){const into=graph.edges.filter(e=>e.to===id);if(into.length){detached=into.at(-1);start=detached.from;fromOut=true;}}
  const ends=(other)=>fromOut?[start,other]:[other,start],base=detached?{nodes:graph.nodes,edges:graph.edges.filter(e=>e!==detached)}:graph;
  for(const n of graph.nodes){const problem=n.id!==start&&connectProblem(base,...ends(n.id));els.get(n.id).classList.toggle('muted',!!problem);}
  const line=svg('fx-wire live');wires.append(line);let hover=null;
  const move=e=>{
   const p=toWorld(...local(e.clientX,e.clientY)),anchor=point(node(start),fromOut);line.setAttribute('d',fromOut?curve(anchor,p):curve(p,anchor));
   const over=nodeAt(e.clientX,e.clientY);if(over!==hover){if(hover)els.get(hover)?.classList.remove('target');hover=over;if(over&&over!==start){const problem=connectProblem(base,...ends(over));if(!problem)els.get(over).classList.add('target');say(problem,!!problem);}else say('');}
  };
  move(event);
  track(event,{move,end:(e,aborted)=>{
   line.remove();for(const el of els.values())el.classList.remove('muted','target');
   const over=aborted?null:nodeAt(e.clientX,e.clientY);
   if(aborted){render();return;}
   if(over===start||(!over&&!detached)){render();return;}
   let problem='';
   change(()=>{if(detached)graph.edges=graph.edges.filter(x=>x!==detached);if(over){problem=connect(...ends(over));if(problem&&detached)graph.edges.push(detached);}});
   say(problem,!!problem);
  }});
 }
 canvas.addEventListener('wheel',e=>{if(!e.ctrlKey&&!e.metaKey)return;e.preventDefault();zoom(view.k*Math.exp(-e.deltaY*.0035),...local(e.clientX,e.clientY),false);},{passive:false});
 canvas.addEventListener('focusin',e=>{const id=e.target.closest('.fx-node')?.dataset.node;if(id&&selected?.node!==id){selected={node:id};render();if(e.target.matches(':focus-visible'))reveal();}});
 mount.addEventListener('keydown',e=>{
  if(dialog.open)return;
  const typing=e.target.matches('input,select,textarea'),mod=e.ctrlKey||e.metaKey,key=e.key.toLowerCase();
  if(e.key==='Escape'){if(!menu.hidden){closeMenu();openButton.focus();}else if(selected&&!typing){selected=null;render();canvas.focus({preventScroll:true});}return;}
  if(mod&&key==='s'){e.preventDefault();save();return;}
  if(typing)return;
  if(mod&&(key==='y'||(key==='z'&&e.shiftKey))){e.preventDefault();step(1);return;}
  if(mod&&key==='z'){e.preventDefault();step(-1);return;}
  if(mod&&key==='d'&&selected?.node){e.preventDefault();duplicate();return;}
  if(!e.target.closest('.fx-canvas')||e.target.closest('button'))return;
  if(['Delete','Backspace'].includes(e.key)&&selected){e.preventDefault();removeSelected();}
  else if(e.key==='Enter'&&selected?.node){e.preventDefault();side.querySelector('input,select,button')?.focus();}
  else if(e.key.startsWith('Arrow')&&selected?.node&&!locked()){
   e.preventDefault();const n=node(selected.node),d=e.shiftKey?50:10;
   if(e.key==='ArrowLeft')n.x-=d;if(e.key==='ArrowRight')n.x+=d;if(e.key==='ArrowUp')n.y-=d;if(e.key==='ArrowDown')n.y+=d;
   commit();drawNode(n);drawWires();renderBar();
  }
 });

 // ---- palette
 for(const [id,label] of groups){
  q('.fx-palette').append(make('h3','',label));
  for(const [type,t] of Object.entries(tools).filter(([,t])=>t.group===id)){
   const b=make('button','fx-tool');b.type='button';b.dataset.add=type;b.innerHTML=icon(t.icon);b.append(make('span','',t.label));
   b.title=t.accepts.length?'takes '+t.accepts.map(x=>typeNames[x]).join(', '):t.hint;
   let dragged=false;
   b.onclick=()=>{if(dragged){dragged=false;return;}addTool(type);};
   b.onpointerdown=event=>{
    if(event.button||locked())return;dragged=false;const from={x:event.clientX,y:event.clientY};let ghost,over=false,lit;
    track(event,{move:e=>{
     if(!ghost&&Math.hypot(e.clientX-from.x,e.clientY-from.y)<6)return;
     if(!ghost){ghost=b.cloneNode(true);ghost.classList.add('fx-ghost');ghost.setAttribute('aria-hidden','true');mount.append(ghost);dragged=true;}
     ghost.style.transform='translate('+(e.clientX-90)+'px,'+(e.clientY-20)+'px)';
     const r=canvas.getBoundingClientRect();over=e.clientX>r.left&&e.clientX<r.right&&e.clientY>r.top&&e.clientY<r.bottom;canvas.classList.toggle('over',over);
     const edge=over&&!['input','output'].includes(type)&&edgeAt(e.clientX,e.clientY);lit?.classList.remove('drop');
     lit=edge?wires.querySelector('[data-edge="'+edgeKey(edge)+'"]').nextSibling:null;lit?.classList.add('drop');
    },end:(e,aborted)=>{
     ghost?.remove();canvas.classList.remove('over');lit?.classList.remove('drop');
     if(ghost&&over&&!aborted){dropTool(type,e.clientX,e.clientY);canvas.focus({preventScroll:true});}
     setTimeout(()=>{dragged=false;},0);
    }});
   };
   q('.fx-palette').append(b);
  }
 }

 // ---- saved workflows
 const menu=make('div','fx-menu');menu.hidden=true;
 const openButton=button('secondary','open',()=>{if(!menu.hidden)return closeMenu();menu.hidden=false;openButton.setAttribute('aria-expanded','true');renderMenu();refresh().then(renderMenu,e=>say(e.message,true));});openButton.setAttribute('aria-expanded','false');
 function closeMenu(){menu.hidden=true;openButton.setAttribute('aria-expanded','false');}
 document.addEventListener('pointerdown',e=>{if(!menu.hidden&&!menu.contains(e.target)&&!openButton.contains(e.target)&&!dialog.contains(e.target))closeMenu();});
 async function refresh(){setSaved((await api('/api/workflows')).workflows);}
 const upsert=w=>setSaved([...saved.filter(x=>x.id!==w.id),w]);
 function setSaved(list){saved=list.sort((a,b)=>a.name.localeCompare(b.name));syncPages();}
 async function mayReplace(text='this workflow has changes that are not saved.'){
  if(locked()){say('wait for the running workflow to finish or cancel it',true);return false;}
  return JSON.stringify(graph)===JSON.stringify(blankGraph())||!dirty()||ask({title:'discard your changes?',text,yes:'discard changes',danger:true});
 }
 function renderMenu(){
  menu.replaceChildren(make('h3','','your workflows'));
  if(!saved.length)menu.append(make('p','','nothing saved yet. build a workflow and save it to use it again.'));
  for(const w of saved){
   const row=make('div','fx-row');row.setAttribute('aria-current',String(w.id===savedId));
   const open=button('',w.name,async()=>{closeMenu();if(await mayReplace())try{setGraph(w.graph,{title:w.name,id:w.id});say('opened '+w.name);}catch(e){say(e.message,true);}});open.title=w.name+' · '+plural(w.graph.nodes.length,'node');
   row.append(open,button('fx-icon','rename '+w.name,async()=>{
    await ask({title:'rename workflow',value:w.name,yes:'rename',action:async value=>{await rename(w.id,value);}});await refresh().catch(()=>{});renderMenu();
   },'pen'),button('fx-icon','delete '+w.name,async()=>{
    if(pages.get(w.id)?.runner.locked()){say('"'+w.name+'" is running. wait for it to finish or cancel it on its page',true);return;}
    const gone=await ask({title:'delete "'+w.name+'"?',text:'this removes the saved workflow. your media files are not affected.',yes:'delete workflow',danger:true,action:()=>api('/api/workflows/'+w.id,{method:'DELETE'})});
    if(gone){if(w.id===savedId){savedId=null;savedText='';draft();renderBar();}setSaved(saved.filter(x=>x.id!==w.id));say('deleted '+w.name);}renderMenu();
   },'bin'));menu.append(row);
  }
  menu.append(make('h3','','start from an example'));
  for(const s of starters){const row=make('div','fx-row');row.append(button('',s.name,async()=>{closeMenu();if(await mayReplace())setGraph(s.graph(),{title:s.name,keepText:true});}));menu.append(row);}
 }
 async function rename(id,value){const w=await api('/api/workflows/'+id,{method:'POST',body:{name:value}});upsert(w);if(id===savedId){name=w.name;nameBox.value=name;draft();}return w;}
 async function save(){
  name=nameBox.value.trim();
  if(!name){say('enter a name to save this workflow',true);nameBox.focus();return;}
  const text=JSON.stringify(graph);saveButton.disabled=true;
  try{
   let w;
   try{w=await api('/api/workflows'+(savedId?'/'+savedId:''),{method:'POST',body:{name,graph:JSON.parse(text)}});}
   catch(e){if(!savedId||e.status!==404)throw e;w=await api('/api/workflows',{method:'POST',body:{name,graph:JSON.parse(text)}});}
   upsert(w);savedId=w.id;savedText=text;name=w.name;nameBox.value=name;draft();say('saved '+name);
  }catch(e){say(e.message,true);if(e.status===409)nameBox.focus();}
  renderBar();
 }
 async function saveCopy(){
  await ask({title:'save a copy',value:(nameBox.value.trim()||'workflow').slice(0,73)+' copy',yes:'save copy',action:async value=>{
   const w=await api('/api/workflows',{method:'POST',body:{name:value,graph}});upsert(w);savedId=w.id;savedText=JSON.stringify(graph);name=w.name;nameBox.value=name;draft();
  }})&&say('saved '+name);
  renderBar();
 }
 nameBox.onchange=async()=>{
  const value=nameBox.value.trim();
  if(!savedId){name=value;draft();return;}
  if(!value||value===name){nameBox.value=name;return;}
  try{await rename(savedId,value);say('renamed to '+name);}catch(e){say(e.message,true);nameBox.value=name;}
 };
 nameBox.onkeydown=e=>{if(e.key==='Enter')nameBox.blur();};
 undoButton=button('fx-icon','undo',()=>step(-1),'undo');redoButton=button('fx-icon','redo',()=>step(1),'redo');saveButton=button('primary','save',save);
 bar.append(undoButton,redoButton,openButton,button('secondary','new',async()=>{if(await mayReplace())setGraph(blankGraph(),{keepText:true});}),button('secondary','save a copy',saveCopy),saveButton,menu);
 q('.fx-zoom').append(button('fx-icon','zoom out',()=>zoom(view.k/1.2),'minus'),zoomText,button('fx-icon','zoom in',()=>zoom(view.k*1.2),'plus'),button('fx-icon','fit to view',()=>fit(),'fit'));

 // ---- a page for every saved workflow
 const pages=new Map();
 const text=(list,id)=>{const n=list.nodes.find(x=>x.id===id);return tools[n.type].label;};
 const steps=g=>(order(g)||g.nodes.map(n=>n.id)).map(id=>g.nodes.find(n=>n.id===id));
 function describe(g){const names=steps(g).filter(n=>!['input','output'].includes(n.type)).map(n=>tools[n.type].label);return names.length?names.length>5?names.slice(0,5).join(', ')+' and '+(names.length-5)+' more':names.join(', '):'no tools yet';}
 // Short labels for the machine in the page header.
 function tags(g){
  const kind=g.nodes.find(n=>n.type==='input')?.params.kind,ends=g.edges.filter(e=>g.nodes.find(n=>n.id===e.to)?.type==='output').map(e=>g.nodes.find(n=>n.id===e.from)),last=ends[0];
  const format=n=>n.params.format||({codec:n.params.codec==='vp9'?'webm':'mp4',compress:'mp4',trim:'cut',gif:'gif',inspect:'txt'})[n.type]||'done';
  return [!kind||kind==='any'?'files':kind,ends.length>1?ends.length+' ways':last?format(last):'done'];
 }
 function createPage(w){
  const root=make('div','fx-page');root.hidden=true;
  root.innerHTML='<section class="section" aria-label="workflow steps"><div class="section-title"><h2>steps</h2><button type="button" class="secondary fx-edit">'+icon('pen')+'<span>edit</span></button></div><p class="notice error-text" data-say role="status"></p><p class="hint fx-stale" hidden>this workflow was changed after this run started. your next run uses the new version.</p><ul class="fx-issues"></ul><ol class="fx-steps"></ol></section>'+runnerHtml;
  pageMount.append(root);
  const q=s=>root.querySelector(s),list=q('.fx-steps'),cards=new Map();
  let latest=normalizeGraph(w.graph),graph=latest,drawn=null,issues=[],timer;
  q('.fx-edit').onclick=()=>edit(w.id);
  function progress(){
   for(const n of graph.nodes){const el=cards.get(n.id);if(!el)continue;el.querySelector('.fx-title span').textContent=n.type==='input'&&runner.count?plural(runner.count,'file'):tools[n.type].summary(n.params);paintLive(el,runner.run?.nodes[n.id],issues.some(i=>i.node===n.id));}
  }
  function render(){
   if(!runner.run&&!runner.locked())graph=latest;
   issues=validate(graph);q('.fx-stale').hidden=graph===latest;
   q('.fx-issues').replaceChildren(...issues.map(i=>make('li','',i.message)));
   if(issues.length){const li=make('li');li.append(button('','edit this workflow to fix it',()=>edit(w.id)));q('.fx-issues').append(li);}
   if(drawn!==graph){
    drawn=graph;cards.clear();let before=null;
    list.replaceChildren(...steps(graph).map(n=>{
     const el=make('li','fx-step'),from=graph.edges.filter(e=>e.to===n.id).map(e=>e.from);el.innerHTML=headHtml(n.type);el.querySelector('strong').textContent=tools[n.type].label;
     // Only say where files come from when it is not the step right before this one.
     if(from.length&&!(from.length===1&&from[0]===before)){const label='from '+from.map(id=>text(graph,id)).join(' and '),p=make('p','fx-from',label);p.title=label;el.querySelector('.fx-head').after(p);}
     before=n.id;cards.set(n.id,el);return el;
    }));
   }
   progress();runner.renderFiles();
  }
  const runner=createRunner(root,{owner:w.id,graph:()=>graph,name:()=>w.name,issues:()=>issues,progress,render,busy:on=>onBusy(w.id,on),
   before(){graph=latest;issues=validate(graph);},
   say(message){clearTimeout(timer);q('[data-say]').textContent=message;timer=setTimeout(()=>{q('[data-say]').textContent='';},6000);}},{recordHistory,saveOutput});
  render();
  return {root,runner,adopt(live){graph=normalizeGraph(live.graph);if(JSON.stringify(graph)===JSON.stringify(latest))graph=latest;runner.adopt(live);},
   update(next){w=next;const g=normalizeGraph(next.graph);if(JSON.stringify(g)!==JSON.stringify(latest)){latest=g;runner.clear();}render();},
   remove(){runner.drop();root.remove();}};
 }
 const pageFor=w=>{if(!pages.has(w.id))pages.set(w.id,createPage(w));return pages.get(w.id);};
 function syncPages(){
  for(const [id,page] of pages){const w=saved.find(x=>x.id===id);if(w)page.update(w);else if(!page.runner.locked()){page.remove();pages.delete(id);}}
  onList(saved.map(w=>{const g=normalizeGraph(w.graph);return {id:w.id,name:w.name,summary:describe(g),tags:tags(g)};}));
 }
 function showPage(id){
  const w=saved.find(x=>x.id===id);if(w)pageFor(w);
  for(const [key,page] of pages)page.root.hidden=key!==id;
 }
 async function edit(id){
  go('workflow');
  if(savedId===id)return;
  const w=saved.find(x=>x.id===id),current=nameBox.value.trim();if(!w)return;
  if(await mayReplace((current?'"'+current+'"':'the workflow in the builder')+' has changes that are not saved. discard them to edit "'+w.name+'"?'))setGraph(w.graph,{title:w.name,id:w.id});
 }

 // ---- start
 savedText=JSON.stringify(graph);
 (async()=>{
  let old;try{old=JSON.parse(localStorage.getItem(DRAFT));if(old){graph=normalizeGraph(old.graph);name=String(old.name||'').slice(0,80);savedId=old.savedId||null;stack=[JSON.stringify(graph)];nameBox.value=name;savedText='';}}catch{}
  render();fit(false);
  try{
   await refresh();const w=saved.find(x=>x.id===savedId);
   if(w)savedText=JSON.stringify(normalizeGraph(w.graph));else savedId=null;
   // Pick up a run that kept going while the page was closed or reloaded.
   const live=(await api('/api/workflow-runs')).run;
   if(live){
    let owner;try{const o=JSON.parse(localStorage.getItem(OWNER));if(o?.run===live.id)owner=o.owner;}catch{}
    const source=saved.find(x=>x.id===owner),same=JSON.stringify(live.graph)===JSON.stringify(graph);
    if(source)pageFor(source).adopt(live);
    else if(same||owner==='builder'||!dirty()||untouched()){
     if(!same){graph=live.graph;name=live.name;nameBox.value=name;savedId=null;savedText='';stack=[JSON.stringify(graph)];at=0;fit(false);}
     runner.adopt(live);
    }else say('another workflow is still running. your unsaved changes were kept',true);
   }
   render();
  }catch(e){say(e.message,true);}
 })();
 return {select(on){mount.hidden=!on;if(!on){closeMenu();return;}if(!shown){shown=true;fit(false);}},show:showPage};
}
