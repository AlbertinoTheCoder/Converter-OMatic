import {formatTime, groupWords, indexWords, phraseMatches, tokenize, transcriptMatches} from '/word-finder/core.mjs';
const $=id=>document.getElementById(id);
const form=$('wf-form'),link=$('wf-link'),query=$('wf-query'),results=$('wf-results');
const status=$('wf-status'),button=$('wf-load'),preview=$('wf-preview');
const files=$('wf-files'),cancel=$('wf-cancel'),progress=$('wf-progress');
const clips=new Map(), partial=$('wf-partial'), transcripts=$('wf-transcripts'), panels=new Map();
let index=indexWords([]),controller,previewURL,previewRequest,revision=0;
function element(tag,value,className){
  const node=document.createElement(tag);
  if(value)node.textContent=value;
  if(className)node.className=className;
  return node;
}
function clearPreview(){
  revision++;previewRequest?.abort();previewRequest=null;
  for(const player of $('wf-video').querySelectorAll('audio,video'))player.pause();
  $('wf-video').replaceChildren();preview.hidden=true;
  if(previewURL){URL.revokeObjectURL(previewURL);previewURL=null;}
}
function showPreview(ms,clip,exact=false){
  clearPreview();
  const ticket=revision,timestamp=formatTime(ms),watch=$('wf-watch'),container=$('wf-video');
  $('wf-preview-title').textContent='preview · '+timestamp+(clip.file?' · '+clip.name:'');
  watch.hidden=true;
  const start=Math.max(0,ms/1000-(exact?0:.55));
  function seek(player){
    player.controls=true;player.playsInline=true;player.preload='metadata';
    player.addEventListener('loadedmetadata',()=>{
      player.currentTime=Math.max(0,Math.min(start,Number.isFinite(player.duration)?player.duration:start));
      player.play().catch(()=>{});
    },{once:true});
  }
  if(clip.file){
    const player=document.createElement(clip.file.type.startsWith('audio/') || /\.(mp3|wav|flac|aac|ogg|opus|m4a|aif|aiff|wma|caf|ac3|amr)$/i.test(clip.name)?'audio':'video');
    seek(player);
    player.addEventListener('error',async()=>{
      if(ticket!==revision)return;
      const request=previewRequest=new AbortController();
      const note=element('p','preparing a compatible preview…','notice');
      container.append(note);
      try {
        const res=await fetch('/api/word-finder/preview?ms='+ms+(exact?'&exact=1':''),{method:'POST',
          headers:{...headers,'Content-Type':'application/octet-stream'},body:clip.file,signal:request.signal});
        if(!res.ok)throw Error();
        const blob=await res.blob();
        if(ticket!==revision)return;
        URL.revokeObjectURL(previewURL);
        previewURL=URL.createObjectURL(blob);
        const fallback=document.createElement('video');fallback.controls=true;fallback.playsInline=true;
        fallback.src=previewURL;container.replaceChildren(fallback);
        fallback.play().catch(()=>{});
      }catch{
        if(ticket===revision)note.textContent='could not preview this format. you can still copy the timestamp.';
      }finally{if(previewRequest===request)previewRequest=null;}
    },{once:true});
    previewURL=URL.createObjectURL(clip.file);
    player.src=previewURL;container.replaceChildren(player);
  }else if(!clip.platform||clip.platform==='youtube'){
    const time=Math.max(0,Math.floor(ms/1000)-(exact?0:1)),player=document.createElement('iframe');
    watch.hidden=false;watch.textContent='open this moment on youtube';
    player.title='YouTube preview near '+timestamp;
    player.allow='autoplay; encrypted-media; picture-in-picture; fullscreen';
    player.allowFullscreen=true;player.referrerPolicy='strict-origin-when-cross-origin';
    player.src='https://www.youtube-nocookie.com/embed/'+clip.id+'?autoplay=1&playsinline=1&start='+time;
    watch.href='https://www.youtube.com/watch?v='+clip.id+'&t='+time+'s';container.replaceChildren(player);
  }else{
    const original=clip.url && new URL(clip.url,location.origin);
    if(original?.protocol==='https:'){
      watch.href=original.href;watch.hidden=false;watch.textContent='open original on '+clip.platform;
    }
    const audioURL=clip.previewUrl && new URL(clip.previewUrl,location.origin);
    if(audioURL?.origin===location.origin && audioURL.pathname.startsWith('/api/word-finder/')){
      const player=document.createElement('audio');
      seek(player);
      player.src=audioURL.href;
      player.addEventListener('error',()=>{
        if(ticket===revision)container.append(element('p','preview expired or unavailable. reload the link to check again.','notice'));
      },{once:true});
      container.replaceChildren(player);
    }else{
      container.append(element('p','preview unavailable for this source. the timestamp is still available.','notice'));
    }
  }
  preview.hidden=false;preview.scrollIntoView({block:'nearest'});
  $('wf-close-preview').focus({preventScroll:true});
}
async function copyTime(timestamp,control){
  let copied=false;
  try {
    if(!navigator.clipboard?.writeText)throw Error();
    await navigator.clipboard.writeText(timestamp);copied=true;
  }catch{
    const input=element('textarea');input.value=timestamp;input.readOnly=true;
    input.style.cssText='position:fixed;left:8px;top:8px;opacity:0;pointer-events:none';
    document.body.append(input);input.select();input.setSelectionRange(0,timestamp.length);
    try{copied=document.execCommand('copy');}catch{}
    input.remove();
  }
  $('wf-copy-status').textContent=copied?'copied '+timestamp:'could not copy automatically. select and copy the displayed timestamp.';
  control.textContent=copied?'copied':'copy';control.focus({preventScroll:true});
  if(copied)setTimeout(()=>{control.textContent='copy';},1100);
}
function resultGroup(text,matches,phrase=false){
  const menu=element(matches.length?'details':'div','','wf-word');
  const label=element(matches.length?'summary':'div','','wf-summary');
  label.append(element('strong',text),element('span',matches.length?
    matches.length+' '+(matches.length===1?'match':'matches'):'✕ '+(phrase?'Phrase not found':'Word not found'),
    matches.length?'hint wf-count':'wf-missing'));
  menu.append(label);
  if(matches.length)menu.addEventListener('toggle',()=>{
    if(!menu.open||menu.children.length!==1)return;
    const list=element('ul','','wf-times');
    for(const {ms,clip,text:spoken} of matches){
      const timestamp=formatTime(ms),row=element('li','','wf-occurrence');
      const name=element('span',clip.name,'wf-source');name.title=clip.name;
      if(partial.checked&&!phrase)name.prepend(element('strong',spoken+' · '));
      const time=element('span',timestamp,'wf-time');
      const copy=element('button','copy','secondary'),play=element('button','preview','secondary');
      copy.type=play.type='button';
      copy.setAttribute('aria-label','copy '+timestamp+' for '+text);
      play.setAttribute('aria-label','preview '+text+' around '+timestamp+' from '+clip.name);
      copy.onclick=()=>copyTime(timestamp,copy);
      play.onclick=()=>showPreview(ms,clip);
      row.append(name,time,copy,play);list.append(row);
    }
    menu.append(list);
  });
  return menu;
}
function highlightTranscripts(){
  const matches=transcriptMatches(query.value,partial.checked);
  for(const entry of panels.values()){
    if(!entry.details.open)continue;
    for(const token of entry.tokens)token.classList.toggle('is-match',matches(token.textContent));
  }
}
function refreshTranscripts(){
  for(const [id,entry] of panels)if(!clips.has(id)){entry.details.remove();panels.delete(id);}
  for(const [id,clip] of clips){
    if(panels.has(id))continue;
    const details=element('details','','wf-transcript');
    const heading=element('summary',clip.name,'wf-summary');heading.title=clip.name;details.append(heading);
    const entry={details,tokens:[],built:false};
    details.addEventListener('toggle',()=>{
      if(!details.open)return;
      if(!entry.built){
        const body=element('div','','wf-transcript-body');
        const words=clips.get(id)?.words??[];
        let row;
        for(const [i,word] of words.entries()){
          if(i%30===0){row=element('p');body.append(row);}
          const token=element('button',word.text,'wf-token');
          token.type='button';token.title=formatTime(word.ms);
          token.setAttribute('aria-label',word.text+' at '+token.title);
          token.addEventListener('click',()=>showPreview(word.ms,clips.get(id),true));
          row.append(token,document.createTextNode(' '));entry.tokens.push(token);
        }
        if(!words.length)body.append(element('p','no speech detected in this source.','notice'));
        details.append(body);entry.built=true;
      }
      highlightTranscripts();
    });
    transcripts.append(details);panels.set(id,entry);
  }
  $('wf-transcript-section').hidden=!clips.size;
}
function display(){
  highlightTranscripts();
  results.replaceChildren();
  if(!clips.size)return;
  const groups=groupWords(query.value,index,partial.checked);
  if(!groups.length){results.append(element('p','type a word or phrase to search your transcripts.','empty'));return;}
  if(groups.length>1){
    const phrase=tokenize(query.value).join(' ');
    results.append(resultGroup('phrase: '+phrase,phraseMatches(phrase,clips.values(),partial.checked),true));
  }
  for(const {text,matches} of groups)results.append(resultGroup(text,matches));
}
function refresh(){
  index=indexWords([...clips.values()].flatMap(clip=>clip.words.map(w=>({...w,clip}))));
  const meta=$('wf-meta');meta.hidden=!clips.size;
  meta.textContent=clips.size+' '+(clips.size===1?'source':'sources')+' · '+[...clips.values()].reduce((sum,c)=>sum+c.words.length,0)+' timed words';
  $('wf-clear').hidden=!clips.size;refreshTranscripts();display();
}
function busyState(on){
  button.disabled=files.disabled=$('wf-clear').disabled=on;link.readOnly=on;
  cancel.hidden=!on;progress.hidden=!on;
  if(on)progress.removeAttribute('value');
}
async function readEvents(response,receive){
  if(!response.ok)throw Error((await response.json()).error);
  if(!response.body)throw Error('the local app did not return transcription progress.');
  const stream=response.body.pipeThrough(new TextDecoderStream()).getReader();
  let rest='';
  try {
    for(;;){
      const {done,value}=await stream.read();
      if(done)break;
      const chunks=(rest+value).split('\n');rest=chunks.pop();
      for(const line of chunks)if(line.trim())receive(JSON.parse(line));
    }
    if(rest.trim())receive(JSON.parse(rest));
  }finally{stream.releaseLock();}
}
function notify(text,error=false){
  status.className=error?'notice error-text':'notice';status.textContent=text;
}
const headers={'X-Converter':'1'};
query.addEventListener('input',display);
partial.addEventListener('change',display);
$('wf-close-preview').onclick=clearPreview;
$('wf-clear').onclick=()=>{clearPreview();clips.clear();refresh();notify('results cleared. saved transcripts are kept for reuse.');};
cancel.onclick=()=>controller?.abort();
document.querySelectorAll('.nav-btn:not([data-tool="word-finder"])').forEach(nav=>nav.addEventListener('click',clearPreview));
form.addEventListener('submit',async event=>{
  event.preventDefault();
  if(controller)return;
  controller=new AbortController();busyState(true);
  try{
    notify('fetching word timings. if captions are unavailable, local transcription may take a few minutes.');
    const res=await fetch('/api/word-finder',{method:'POST',headers:{...headers,'Content-Type':'text/plain; charset=utf-8'},body:link.value.trim(),signal:controller.signal});
    const body=await res.json();
    if(!res.ok)throw Error(body.error);
    const platform=body.platform||'youtube';
    const brand={youtube:'YouTube',tiktok:'TikTok',instagram:'Instagram',facebook:'Facebook'}[platform];
    const name=body.title?brand+' · '+body.title:brand+' · '+body.id;
    clips.set(platform+':'+body.id,{...body,platform,name});refresh();
    notify(body.cached?'saved transcript loaded.':body.source==='captions'?'word-timed captions loaded.':'local transcription ready. timestamps are estimates.');
  }catch(error){
    notify(controller.signal.aborted?'lookup cancelled.':error.message,!controller.signal.aborted);
  }finally{controller=null;busyState(false);}
});
files.addEventListener('change',async()=>{
  if(controller||!files.files.length)return;
  const selected=[...files.files];files.value='';
  if(selected.length>24){notify('choose up to 24 clips at a time.',true);return;}
  controller=new AbortController();busyState(true);
  let ready=0,cached=0,empty=0;const failures=[];const device=new Set();
  try{
    for(const [i,file] of selected.entries()){
      if(controller.signal.aborted)break;

      const label=(i+1)+'/'+selected.length+' · '+file.name;
      progress.removeAttribute('value');notify(label+' · reading clip');
      let completed;
      try{
        const res=await fetch('/api/word-finder/local',{method:'POST',headers:{...headers,'Content-Type':'application/octet-stream'},body:file,signal:controller.signal});
        await readEvents(res,event=>{
          if(event.stage==='error')throw Error(event.error);
          if(event.stage==='complete'){completed=event;return;}
          if(Number.isFinite(event.processed)&&event.duration>0)progress.value=Math.min(.99,event.processed/event.duration);
          else progress.removeAttribute('value');
          notify(label+' · '+event.stage+(event.device?' · '+(event.device==='cuda'?'gpu':'cpu'):''));
        });
        if(!completed)throw Error('transcription ended before returning a result.');
        if(!completed.words.length)empty++;
        const id='file:'+completed.fingerprint+':'+file.name;
        clips.set(id,{id,file,name:file.name,words:completed.words});refresh();
        ready++;cached+=Number(completed.cached);device.add(completed.device==='cuda'?'gpu':'cpu');
      }catch(error){if(!controller.signal.aborted)failures.push(file.name+': '+error.message);}
    }
    notify((controller.signal.aborted?'cancelled · ':'')+ready+'/'+selected.length+' clips ready'+
      (cached?' · '+cached+' from cache':'')+
      (device.size?' · '+[...device].join(' / '):'')+
      (empty?' · '+empty+' with no detected speech':'')+
      (failures.length?' · '+failures.join(' · '):''),!!failures.length);
  }finally{controller=null;busyState(false);}
});
