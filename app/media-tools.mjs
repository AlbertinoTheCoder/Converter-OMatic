import {execFile,spawn} from 'node:child_process';
import {promisify} from 'node:util';
import {mkdtemp,rm,writeFile,stat} from 'node:fs/promises';
import {join,extname,basename} from 'node:path';

const exec=promisify(execFile);
const allowed='mov,mpegts,matroska,avi,asf,flv,ogg,wav,mp3,flac,aac,aiff,ape,wv,ac3,amr,mpeg,mpegvideo,vc1,h264,hevc,av1,ivf,mpjpeg,image2,png_pipe,jpeg_pipe,jpegls_pipe,webp_pipe,bmp_pipe,tiff_pipe,ico,gif,avif,heif,exr_pipe,jxl_pipe,psd_pipe,dpx_pipe,qoi_pipe,pam_pipe,pbm_pipe,pgm_pipe,ppm_pipe,dds_pipe,targa';
const images=/^(?:.*_pipe|image2|ico|avif|heif|gif|targa)$/;
const imageExt=/^\.(?:png|jpe?g|webp|bmp|tiff?|ico|gif|heic|heif|avif|jxl|tga|dds|qoi|exr)$/i;
const limit=(v,min,max,d)=>Number.isFinite(Number(v))&&v!==''&&v!=null?Math.min(max,Math.max(min,Number(v))):d;
const finite=(v)=>Number.isFinite(Number(v))&&v!==''&&v!=null?Number(v):null;
const fpsOf=v=>{const [n,d]=String(v??'').split('/').map(Number);return d>0&&n>0?n/d:null;};
const readable=(v)=>String(v).replace(/[\u0000-\u001f\u007f]/g,' ').slice(0,512);
const sizeStr=x=>x>=1048576?(x/1048576).toFixed(2)+' mib':x>=1024?(x/1024).toFixed(1)+' kib':x+' bytes';
const seconds=(x)=>x.toFixed(3).replace(/\.?0+$/,'')+' s';
const kbps=(x)=>Math.round(Number(x)/1000)+' kbps';
const base=['-hide_banner','-nostdin','-v','error','-y'];
const ffInput=(p)=>['-protocol_whitelist','file,pipe','-format_whitelist',allowed,'-i',p];
const mp4Flags=(f)=>['mp4','mov'].includes(f)?['-movflags','+faststart']:[];
const audioArgs={mp3:['-c:a','libmp3lame','-b:a','320k'],wav:['-c:a','pcm_s16le'],flac:['-c:a','flac']};
const qualityOptions={high:17,balanced:22,small:29};
const fmtMux={mp4:'mp4',mkv:'matroska',mov:'mov',webm:'webm',avi:'avi'};
const displayDimensions=(v)=>Math.abs(Number(v?.side_data_list?.find(x=>x.rotation!=null)?.rotation)||0)%180===90?[v.height,v.width]:[v?.width,v?.height];

export async function probeMedia(input,{name=input,signal}={}) {
  const {stdout}=await exec('ffprobe',['-v','error','-protocol_whitelist','file,pipe','-format_whitelist',allowed,'-show_streams','-show_format','-show_data_hash','sha256','-of','json',input],{windowsHide:true,timeout:30000,maxBuffer:4*1024*1024,signal});
  const data=JSON.parse(stdout), format=data.format||{}, streams=data.streams||[];
  const video=streams.find(s=>s.codec_type==='video'&&!s.disposition?.attached_pic);
  const audio=streams.find(s=>s.codec_type==='audio');
  const kind=video&&(format.format_name?.split(',').some(f=>images.test(f))||imageExt.test(extname(name))&&!audio)?'image':video?'video':audio?'audio':null;
  if(!kind)throw new Error('this file has no video, audio or image stream');
  const duration=Number(format.duration)||Number(video?.duration)||Number(audio?.duration)||0;
  const [width,height]=displayDimensions(video);
  const fps=fpsOf(video?.avg_frame_rate)||fpsOf(video?.r_frame_rate);
  const rows=[];
  const add=(label,value)=>{if(value!=null&&value!=='')rows.push({label,value:readable(value)});};
  add('file name',basename(name));add('media type',kind);
  if(finite(format.size)!=null)add('file size',sizeStr(Number(format.size))+' ('+format.size+' bytes)');
  add('container',format.format_name);
  if(duration>0)add('duration',seconds(duration));
  if(width&&height)add('resolution',width+' × '+height);
  if(fps&&kind==='video')add('frame rate',Number(fps.toFixed(3))+' fps');
  add(kind==='image'?'image codec':'video codec',video?.codec_name);
  add('pixel format',video?.pix_fmt);
  if(video?.bit_rate)add('video bitrate',kbps(video.bit_rate));
  add('audio codec',audio?.codec_name);
  if(audio?.bit_rate)add('audio bitrate',kbps(audio.bit_rate));
  if(audio?.sample_rate)add('sample rate',audio.sample_rate+' hz');
  add('audio channels',audio?.channels);
  if(format.bit_rate)add('total bitrate',kbps(format.bit_rate));
  for (const [label,tags] of [['metadata',format.tags],['video metadata',video?.tags],['audio metadata',audio?.tags]]) {
    for(const [key,value] of Object.entries(tags||{}).slice(0,24))add(label+' · '+readable(key).toLowerCase(),value);
  }
  return {kind,format,streams,video,audio,duration,width,height,fps,report:{rows,text:rows.map(r=>r.label+': '+r.value).join('\n')+'\n'}};
}

function encodeVideo(format,encoder,quality='balanced'){
  const q=qualityOptions[quality]??22;
  if(format==='webm')return ['-c:v','libvpx-vp9','-crf',String(q+6),'-b:v','0','-deadline','good','-cpu-used','3','-c:a','libopus','-b:a','160k'];
  const audio=['-c:a','aac','-b:a','192k'];
  if(encoder?.id==='nvenc')return ['-c:v',encoder.codec,'-preset','p5','-rc','vbr','-cq',String(q+1),'-b:v','0',...audio];
  if(encoder?.id==='amf')return ['-c:v',encoder.codec,'-quality','quality','-rc','cqp','-qp_i',String(q),'-qp_p',String(q),...audio];
  if(encoder?.id==='qsv')return ['-c:v',encoder.codec,'-global_quality',String(q),...audio];
  return ['-c:v','libx264','-preset','fast','-crf',String(q),...audio];
}
function ff(job,args,{signal,duration=0,start=0,span=99}={}) {
  signal?.throwIfAborted();
  return new Promise((resolve,reject)=>{
    const child=spawn('ffmpeg',[...base,'-filter_threads','2','-filter_complex_threads','2','-progress','pipe:1',...args],{windowsHide:true,stdio:['ignore','pipe','pipe'],signal});
    let error='', pending='';
    const timed=setTimeout(()=>child.kill(),60*60*1000);timed.unref();
    child.stderr.on('data',x=>{error=(error+x).slice(-2000);});
    child.stdout.on('data',x=>{
      const lines=(pending+x).split(/\r?\n/);pending=lines.pop();
      for(const line of lines){
        const m=line.match(/^out_time_us=(\d+)$/);
        if(m&&duration>0)job.progress=Math.min(99,Math.max(job.progress??0,Math.floor(start+span*Number(m[1])/1e6/duration)));
      }
    });
    child.on('error',e=>{clearTimeout(timed);reject(e);});
    child.on('close',code=>{clearTimeout(timed);if(signal?.aborted)reject(new Error('cancelled'));else if(code)reject(new Error(error.trim().split('\n').slice(-2).join(' ').slice(0,500)||'ffmpeg could not process this file'));else resolve();});
  });
}
async function encode(job,format,args,output,{signal,encoder,quality,duration,start=0,span=99}){
  const run=enc=>ff(job,[...args,...encodeVideo(format,enc,quality),...mp4Flags(format),output],{signal,duration,start,span});
  if(encoder&&format!=='webm'){
    try{await run(encoder);job.encoder=encoder.label;return;}
    catch(e){if(signal?.aborted)throw e;job.stage='gpu encode unavailable · retrying on cpu';job.fallbackReason=encoder.label+' could not encode this file; used cpu';}
  }
  await run(null);job.encoder='cpu';
}
const output=(j,suffix,ext)=>{j.outputName=j.name.replace(/\.[^.]+$/,'')+suffix+'.'+ext;j.output=join(j.dir,'media-result.'+ext);return j.output;};
async function precedingKeyframe(j,start,signal){
  if(start<0.0005)return 0;
  const {stdout}=await exec('ffprobe',['-v','error','-protocol_whitelist','file,pipe','-format_whitelist',allowed,'-select_streams','v:0','-read_intervals',Math.max(0,start-45).toFixed(6)+'%'+(start+0.001).toFixed(6),'-show_packets','-show_entries','packet=pts_time,flags','-of','csv=p=0',j.input],{signal,windowsHide:true,timeout:30000,maxBuffer:4*1024*1024});
  const ts=Number(j.media.format.start_time)||0;
  return stdout.split(/\r?\n/).map(x=>x.split(',')).reduce((n,[p,f])=>f?.includes('K')&&finite(p)!=null&&Number(p)-ts<=start+0.0001?Math.max(n,Number(p)-ts):n,0);
}
async function trim(j,p,c) {
  if(j.media.kind!=='video'||!j.media.duration)throw new Error('choose a video with a known duration');
  const from=finite(p.start), to=finite(p.end);
  if(from==null||to==null||from<0||to-from<0.001||to>j.media.duration+0.001)throw new Error('choose a start and end inside the video');
  if(p.method==='lossless'){
    const original=extname(j.name).slice(1).toLowerCase();
    const format=fmtMux[original]?original:'mkv';
    const key=await precedingKeyframe(j,from,c.signal);
    j.stage='copying from nearest keyframe';j.encoder='stream copy';
    await ff(j,['-ss',key.toFixed(6),...ffInput(j.input),'-t',(to-key).toFixed(6),'-map','0:v:0','-map','0:a:0?','-c','copy','-avoid_negative_ts','make_zero',...mp4Flags(format),output(j,'-trimmed',format)],{...c,duration:to-key});
    j.method='lossless · starts at '+key.toFixed(3)+' s';
    return;
  }
  j.stage='trimming to selected frames'; j.method='frame-accurate';
  const out=output(j,'-trimmed','mp4');
  await encode(j,'mp4',[...ffInput(j.input),'-ss',String(from),'-t',String(to-from),'-map','0:v:0','-map','0:a:0?','-vf','scale=trunc(iw/2)*2:trunc(ih/2)*2,format=yuv420p'],out,{...c,duration:to-from});
}
const videoKeys=['codec_name','codec_tag_string','profile','width','height','pix_fmt','level','time_base','r_frame_rate','sample_aspect_ratio','field_order','color_range','color_space','color_transfer','color_primaries','extradata_hash'];
const audioKeys=['codec_name','codec_tag_string','profile','sample_rate','channels','channel_layout','sample_fmt','time_base','extradata_hash'];
const streamSig=(s,keys)=>s?JSON.stringify(keys.map(k=>s[k]??null)):'';
function compatible(sources){
  const make=x=>JSON.stringify([streamSig(x.media.video,videoKeys),streamSig(x.media.audio,audioKeys),displayDimensions(x.media.video),x.media.video?.side_data_list?.find(e=>e.rotation!=null)?.rotation??0]);
  return sources.every(x=>x.media.streams.length===(x.media.audio?2:1)&&make(x)===make(sources[0]));
}
async function merge(j,p,c){
  const sources=c.sources;
  if(!Array.isArray(sources)||sources.length<2||sources.length>20||sources.some(s=>s.media?.kind!=='video'||!s.media.duration))throw new Error('choose two to twenty valid video clips');
  const format=['mp4','mov','mkv','webm'].includes(p.format)?p.format:'mp4';
  const height=[360,480,720,1080,1440,2160].includes(Number(p.resolution))?Number(p.resolution):null;
  const fps=[24,25,30,50,60].includes(Number(p.fps))?Number(p.fps):null;
  const duration=sources.reduce((sum,s)=>sum+s.media.duration,0);
  const scratch=await mkdtemp(join(j.dir,'merge-'));
  const out=output(j,'-merged',format);
  async function concat(files,hasAudio,timeoutDuration,phase){
    const manifest=join(scratch,'queue.ffconcat');
    const concatPath=x=>x.replace(/\\/g,'/').replace(/'/g,"'\\''");
    await writeFile(manifest,'ffconcat version 1.0\n'+files.map(x=>"file '"+concatPath(x)+"'").join('\n')+'\n');
    return ff(j,['-f','concat','-safe','0','-protocol_whitelist','file,pipe','-i',manifest,'-map','0:v:0',...(hasAudio?['-map','0:a:0']:[]),'-c','copy',...mp4Flags(format),out],{...c,duration:timeoutDuration,start:phase,span:99-phase});
  }
  try{
    if(p.method!=='encode'&&!height&&!fps&&compatible(sources)){
      j.stage='joining matching streams without re-encoding';
      try{await concat(sources.map(x=>x.input),!!sources[0].media.audio,duration,0);j.method='lossless';j.encoder='stream copy';return;}
      catch(e){if(c.signal?.aborted)throw e;j.progress=0;}
    }
    const first=sources[0].media, sar=fpsOf(first.video?.sample_aspect_ratio?.replace(':','/'))||1;
    const h=Math.min(2160,height||Math.max(2,Math.round(first.height/2)*2));
    const aspect=first.width/first.height*(first.width===first.video.width?sar:1/sar);
    const w=Math.min(4096,Math.max(2,Math.round(h*aspect/2)*2));
    const rate=fps||Math.min(60,first.fps||30);
    const hasAudio=sources.some(s=>s.media.audio);
    const clips=[];
    let elapsed=0;
    let useEncoder=c.encoder;
    for(const [n,s] of sources.entries()){
      c.signal?.throwIfAborted();
      j.stage='matching clip '+(n+1)+' of '+sources.length;
      const d=s.media.duration;
      const file=join(scratch,'clip-'+n+'.'+format);
      const av=[...ffInput(s.input)];
      if(hasAudio&&!s.media.audio)av.push('-f','lavfi','-i','anullsrc=r=48000:cl=stereo');
      av.push('-map','0:v:0','-vf','scale=w='+w+':h='+h+':reset_sar=1:force_original_aspect_ratio=decrease:force_divisible_by=2,pad='+w+':'+h+':(ow-iw)/2:(oh-ih)/2,setsar=1,fps='+rate+',format=yuv420p');
      if(hasAudio)av.push('-map',s.media.audio?'0:a:0':'1:a:0','-af','apad','-ar','48000','-ac','2');
      av.push('-t',d.toFixed(6));
      await encode(j,format,av,file,{...c,encoder:useEncoder,quality:p.quality,duration:d,start:elapsed/duration*92,span:d/duration*92});
      if(useEncoder&&format!=='webm'&&j.encoder==='cpu'){
        useEncoder=null;
        if(n>0){clips.length=0;elapsed=0;return await merge(j,{...p,method:'encode'},{...c,encoder:null});}
      }
      clips.push(file);elapsed+=d;
    }
    j.stage='joining normalized clips';
    await concat(clips,hasAudio,duration,92);
    j.method='matched resolution and frame rate';
  }finally{await rm(scratch,{recursive:true,force:true}).catch(()=>{});}
}
async function clean(j,p,c){
  if(!j.media.audio)throw new Error('choose an audio file or video with an audio track');
  if(!audioArgs[p.format])throw new Error('choose mp3, wav or flac');
  const mode=p.operation;
  if(!['noise','vocals','instrumental'].includes(mode))throw new Error('choose a cleanup method');
  const out=output(j,'-'+(mode==='noise'?'cleaned':mode),p.format);
  let input=j.input;
  const scratch=await mkdtemp(join(j.dir,'clean-'));
  try{
    if(mode!=='noise'){
      const {separateAudio}=await import('./ai-media.mjs');
      input=join(scratch,'separated.wav');
      j.stage='loading local separation model';j.progress=null;
      const result=await separateAudio({input:j.input,output:input,mode,gpu:c.gpu,signal:c.signal,onProgress:(ratio,stage)=>{j.progress=ratio==null?null:Math.floor(ratio*90);if(stage)j.stage=stage.toLowerCase();}});
      j.encoder=result.backend;j.fallbackReason=result.fallbackReason||'';
    }else j.encoder='cpu';
    j.stage=mode==='noise'?'removing background noise':'encoding separated audio';
    const strength=limit(p.strength,0,100,60);
    const filter=mode==='noise'&&strength>0?['-af','afftdn=nr='+(strength*0.32).toFixed(2)+':nf=-45:tn=1:gs=5']:[];
    await ff(j,[...ffInput(input),'-map','0:a:0','-vn',...filter,...audioArgs[p.format],out],{...c,duration:j.media.duration,start:mode==='noise'?0:90,span:mode==='noise'?99:9});
    j.method=mode==='noise'?'background noise reduction':mode==='vocals'?'local vocal isolation':'local instrumental extraction';
  }finally{await rm(scratch,{recursive:true,force:true}).catch(()=>{});}
}
async function upscale(j,p,c){
  if(j.media.kind!=='image')throw new Error('choose a still image');
  const scale=Number(p.scale);
  if(![2,4].includes(scale)||!['png','jpg','webp'].includes(p.format))throw new Error('choose a valid scale and output format');
  if(j.media.width*j.media.height*scale*scale>32_000_000)throw new Error('the output would exceed 32 megapixels. try 2x or a smaller source image');
  const {upscaleImage}=await import('./ai-media.mjs');
  const scratch=await mkdtemp(join(j.dir,'upscale-'));
  try{
    const source=join(scratch,'source.png'), enhanced=join(scratch,'enhanced.png');
    j.stage='preparing source image';j.progress=null;
    await ff(j,[...ffInput(j.input),'-frames:v','1',source],c);
    const res=await upscaleImage({input:source,output:enhanced,scale,gpu:c.gpu,signal:c.signal,onProgress:(ratio,stage)=>{j.progress=ratio==null?null:Math.floor(ratio*96);if(stage)j.stage=stage.toLowerCase();}});
    j.encoder=res.backend;j.fallbackReason=res.fallbackReason||'';
    const quality=limit(p.quality,1,100,90);
    j.stage='saving upscaled image';j.progress=97;
    const args=p.format==='jpg'?['-q:v',String(Math.round(31-(quality-1)*29/99))]:p.format==='webp'?['-c:v','libwebp','-quality',String(quality)]:['-compression_level','5'];
    await ff(j,[...ffInput(enhanced),'-frames:v','1',...args,output(j,'-'+scale+'x',p.format)],c);
    const check=await probeMedia(j.output,{signal:c.signal});
    if(check.width!==j.media.width*scale||check.height!==j.media.height*scale)throw new Error('the local model returned unexpected image dimensions');
    j.method='real-esrgan · '+scale+'x';
  }finally{await rm(scratch,{recursive:true,force:true}).catch(()=>{});}
}
export const mediaModes=new Set(['trim','clean','merge','inspect','upscale']);
export async function runMediaTool(j,p,c){
  j.method='';j.encoder='cpu';j.fallbackReason='';
  if(p.mode==='inspect'){
    j.stage='preparing report';j.encoder='ffprobe';
    await writeFile(output(j,'-report','txt'),j.media.report.text,'utf8');
    j.method='media report';
  }else if(p.mode==='trim')await trim(j,p,c);
  else if(p.mode==='merge')await merge(j,p,c);
  else if(p.mode==='clean')await clean(j,p,c);
  else if(p.mode==='upscale')await upscale(j,p,c);
  else throw new Error('unknown media tool');
  c.signal?.throwIfAborted();
  j.outputSize=(await stat(j.output)).size;
  if(j.outputSize<=0)throw new Error('the result was empty');
}
export async function createPreview(job,kind,signal){
  if(kind==='audio'&&!job.media.audio)throw new Error('no audio track');
  if(kind==='video'&&job.media.kind!=='video')throw new Error('no video track');
  if(kind==='image'&&job.media.kind!=='image')throw new Error('not an image');
  const ext={audio:'.mp3',video:'.mp4',image:'.png'}[kind];
  const out=join(job.dir,'source-preview'+ext);
  if((await stat(out).catch(()=>null))?.size>0)return out;
  const pending=join(job.dir,'pending-'+kind+ext);
  const {rename}=await import('node:fs/promises');
  const options=kind==='audio'?['-map','0:a:0','-vn','-c:a','libmp3lame','-b:a','160k']:kind==='image'?['-frames:v','1']:['-map','0:v:0','-map','0:a:0?','-vf',"scale=-2:min(480\\,trunc(ih/2)*2),format=yuv420p",'-c:v','libx264','-preset','ultrafast','-crf','25','-c:a','aac','-movflags','+faststart'];
  await ff({},[...ffInput(job.input),...options,pending],{signal});
  await rename(pending,out);
  return out;
}