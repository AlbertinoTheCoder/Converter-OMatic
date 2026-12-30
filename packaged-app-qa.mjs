import {execFile,spawn} from 'node:child_process';
import assert from 'node:assert/strict';
import {promisify} from 'node:util';
import {mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {tmpdir} from 'node:os';
import {setTimeout as wait} from 'node:timers/promises';
const envFile=process.argv[2];if(!envFile)throw Error('pass the disposable installer root');
const base=resolve(envFile),work=await mkdtemp(join(tmpdir(),'converter-real-package-'));
const state=JSON.parse((await readFile(join(base,'state','backend.json'),'utf8')).replace(/^\uFEFF/,''));
const config=JSON.parse((await readFile(join(base,'current.json'),'utf8')).replace(/^\uFEFF/,''));
const origin='http://127.0.0.1:'+state.port;
const dir=(c)=>join(base,'components',c.id,c.sha256,c.entry||'');
const ffEntry=(config.manifest||config).components.find(x=>x.id==='ffmpeg');
let ff=join(dir(ffEntry),'ffmpeg.exe');
try{await readFile(ff);}catch{ff=join(dir(ffEntry),'bin','ffmpeg.exe');}
const run=promisify(execFile),ffm=(...a)=>run(ff,['-nostdin','-v','error','-y',...a],{windowsHide:true,timeout:60000});
const post=(path,body,h={})=>fetch(origin+path,{method:'POST',headers:{Origin:origin,'X-Converter':'1',...h},body});
const log=(s)=>console.log(s);
const pulse=()=>post('/presence','packaged-media-qa').catch(()=>{});
await pulse();const heartbeat=setInterval(pulse,2500);heartbeat.unref();
async function upload(file){const r=await post('/api/jobs',await readFile(file),{'X-Filename':encodeURIComponent(file.split(/[\\/]/).at(-1))});const j=await r.json();assert.equal(r.status,201,j.error);return j;}
async function runJob(j,params){
 const r=await post('/api/jobs/'+j.id+'/run',JSON.stringify(params),{'Content-Type':'application/json'});assert.equal(r.status,202,await r.text());
 for(let i=0;i<560;i++){
  const done=await(await fetch(origin+'/api/jobs/'+j.id)).json();
  if(done.state==='error')throw Error(params.mode+': '+done.error);
  if(done.state==='done'){
   const f=await fetch(origin+'/api/jobs/'+j.id+'/file');
   assert.equal(f.status,200);assert.ok((await f.arrayBuffer()).byteLength>0);
   log(params.mode+' '+(params.operation||params.format||'')+' → '+(done.encoder||'local')+' ('+done.outputSize+' bytes)');return done;}
  await wait(250);
 }
 throw Error('test media job timed out');
}
try{
 const vid=join(work,'test.mp4'),web=join(work,'other.webm'),img=join(work,'photo.png');
 await ffm('-f','lavfi','-i','testsrc2=s=128x72:r=25:d=3','-f','lavfi','-i','sine=f=1100:d=3','-c:v','libx264','-c:a','aac',vid);
 await ffm('-f','lavfi','-i','testsrc2=s=168x96:r=24:d=2','-c:v','libvpx-vp9',web);
 await ffm('-f','lavfi','-i','testsrc=s=128x72','-frames:v','1',img);
 const health=await fetch(origin+'/health');assert.ok(health.ok);log('tested packaged backend '+health.headers.get('x-converter-version'));
 const nodes=await Promise.all([vid,web,img].map(upload));
 assert.equal(nodes[0].report.rows.find(row=>row.label==='frame rate')?.value,'25 fps');
 for(const args of [{mode:'trim',start:.3,end:2.6,method:'accurate'},{mode:'extract',format:'wav',sampleRate:'source'},{mode:'compress',target:1,resolution:'source',quality:'fast'},{mode:'gif',start:0,end:1,fps:12,resolution:'source'},{mode:'clean',operation:'noise',format:'flac',strength:60},{mode:'clean',operation:'vocals',format:'wav'},{mode:'clean',operation:'instrumental',format:'mp3'}])await runJob(nodes[0],args);
 await runJob(nodes[0],{mode:'merge',ids:[nodes[0].id,nodes[1].id],method:'auto',format:'mp4',resolution:360,fps:30});
 for(const args of [{mode:'inspect'},{mode:'convert',format:'webp'},{mode:'upscale',scale:2,format:'png'},{mode:'upscale',scale:4,format:'webp'}])await runJob(nodes[2],args);
 const px=await post('/api/pixel-webp',await readFile(img),{'Content-Type':'image/png'});assert.ok(px.ok);assert.equal(Buffer.from(await px.arrayBuffer()).subarray(8,12).toString(),'WEBP');
 const voice=await readFile(new URL('./tests/jfk.flac',import.meta.url));
 const imported=async()=>{
  const r=await post('/api/word-finder/local',voice,{'Content-Type':'application/octet-stream'});
  const body=await r.text();assert.equal(r.status,200,body);
  return body.trim().split('\n').map(l=>JSON.parse(l));
 };
 const events=await imported(), speech=events.at(-1);
 assert.equal(speech.stage,'complete',JSON.stringify(events));
 assert.equal(speech.model,'small');assert.equal(speech.cached,false);
 assert.ok(events.some(e=>e.stage==='transcribing'&&e.processed>0));
 assert.ok(speech.words.some(w=>w.text.toLowerCase().startsWith('americans')&&w.ms>0));
 assert.equal((await imported()).at(-1).cached,true);
 const hevc=join(work,'hevc-input.mp4'),compatible=join(work,'compatible.mp4');
 await ffm('-f','lavfi','-i','testsrc2=s=128x72:r=30:d=1','-f','lavfi','-i','sine=f=440:d=1','-c:v','libx265','-preset','ultrafast','-c:a','aac',hevc);
 const source=await upload(hevc);assert.equal(source.videoCodec,'hevc');
 const converted=await runJob(source,{mode:'codec',codec:'h264'});assert.equal(converted.outputName,'hevc-input-h264.mp4');
 const result=await fetch(origin+'/api/jobs/'+source.id+'/file');
 await writeFile(compatible,Buffer.from(await result.arrayBuffer()));
 const {stdout:probe}=await run(join(resolve(ff,'..'),'ffprobe.exe'),['-v','error','-show_streams','-of','json',compatible],{windowsHide:true,timeout:30000});
 const tracks=JSON.parse(probe).streams;assert.deepEqual(tracks.map(track=>track.codec_name),['h264','aac']);
 assert.equal(tracks[0].avg_frame_rate,'30/1');assert.equal(tracks[0].pix_fmt,'yuv420p');
 await ffm('-xerror','-i',compatible,'-f','null','-');
 log('Packaged codec converter: HEVC to H.264 with AAC, frame rate preserved and decoded successfully.');
 const page=await(await fetch(origin)).text();assert.match(page,/data-tool="codec"/);assert.match(page,/id="wf-files"[^>]+multiple/);
 assert.match(page,/data-tool="code-translator"/);
 const translatorCore=await fetch(origin+'/code-translator-core.mjs');
 assert.equal(translatorCore.status,200);
 const {translateCode}=await import('data:text/javascript;base64,'+Buffer.from(await translatorCore.text()).toString('base64'));
 assert.equal(translateCode('morse','encode','SOS'),'... --- ...');
 assert.equal(translateCode('morse','decode','... --- ...'),'SOS');
 assert.equal(translateCode('base64','decode','Y2FmZsOo'),'caffè');
 const translatorUi=await fetch(origin+'/code-translator-ui.mjs');
 assert.equal(translatorUi.status,200);
 assert.match(await translatorUi.text(),/code-translator-core\.mjs/);
 log('Packaged offline code translator, Morse and UTF-8 Base64 verified.');
 assert.match(page,/id="tiktok-sign-in" hidden/);
 const signInExternal=await fetch(origin+'/api/tiktok/sign-in', {method:'POST',headers:{Origin:'https://example.com','X-Converter':'1'}});
 assert.equal(signInExternal.status,403);
 assert.match(page,/id="wf-partial"/);
 assert.match(page,/rel="icon"[^>]+href="\/tab-icon-v2\.png"/);
 const favicon=await fetch(origin+'/tab-icon-v2.png');
 assert.equal(favicon.status,200);assert.equal(favicon.headers.get('content-type'),'image/png');
 const png=Buffer.from(await favicon.arrayBuffer());
 assert.equal(png.readUInt32BE(16),32);assert.equal(png.readUInt32BE(20),32);
 log('Packaged browser tab icon and partial-matching control verified.');
 log('Packaged Word Finder recognized speech offline with Whisper Small; real progress and cache reuse passed.');
 const dist=await(await fetch(origin+'/api/distribution/history')).json();assert.ok(dist.records.length>=8);
 assert.ok((await(await fetch(origin+'/pixel/worker.js')).text()).includes('gifOut'));
 log('Verified durable history, FFprobe, bundled media tools and the pixel WebP encoder.');
 const dl=(config.manifest||config).components.find(x=>x.id==='ytdlp');
 const dlPath=join(dir(dl),'yt-dlp.exe');
 try { log('bundled yt-dlp: '+(await run(dlPath,['--version'],{windowsHide:true})).stdout.trim()); } catch (e) {log('bundled yt-dlp probe needs resolved installer entry: '+e.message); }
}finally{clearInterval(heartbeat);await rm(work,{recursive:true,force:true});}
