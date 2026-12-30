import {createHash, randomUUID} from 'node:crypto';
import {createWriteStream, existsSync} from 'node:fs';
import {mkdir, mkdtemp, readFile, rename, rm, stat, writeFile} from 'node:fs/promises';
import {homedir,tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {Transform} from 'node:stream';
import {pipeline} from 'node:stream/promises';
import {StringDecoder} from 'node:string_decoder';
import {spawn} from 'node:child_process';

const here = path => fileURLToPath(new URL(path,import.meta.url));
const python = process.env.CONVERTER_PYTHON || process.env.CONVERTER_WORD_FINDER_PYTHON || here('./.word-finder-venv/Scripts/python.exe');
const worker = here('./word-finder-local-worker.py');
const root = process.env.CONVERTER_DATA_DIR ? join(process.env.CONVERTER_DATA_DIR,'word-finder-cache') : process.env.CONVERTER_WORD_CACHE || join(process.env.LOCALAPPDATA || homedir(),"Converter O'Matic",'word-finder');
const model = process.env.CONVERTER_WORD_MODEL === 'base' ? 'base' : 'small';
const maxBytes = 2 * 1024 ** 3;
let active = false, previewing = false;
export const localWordsBusy = ()=>active || previewing;
const formats='mov,mp4,m4a,3gp,3g2,mj2,matroska,webm,wav,mp3,flac,ogg,aac,avi,mpeg,mpegts,asf,aiff,ac3,amr,opus,flv,w64,caf';
const input = file => ['-nostdin','-v','error','-protocol_whitelist','file','-format_whitelist',formats,'-i',file];

function run(bin,args,signal,onLine,timeout) {
  return new Promise((resolve,reject)=>{
    if (signal.aborted) {reject(signal.reason);return;}
    const child=spawn(bin,args,{stdio:['ignore',onLine?'pipe':'ignore','pipe'],windowsHide:true});
    const decoder=new StringDecoder('utf8');
    let pending='', protocolError, timedOut=false, tail='';
    const ingest=text=>{
      pending+=text;
      const lines=pending.split('\n');
      pending=lines.pop();
      if (pending.length>16*1024*1024) throw Error('transcript too large');
      for (const line of lines) if (line.trim()) onLine(JSON.parse(line));
    };
    child.stdout?.on('data',data=>{
      try {ingest(decoder.write(data));} catch(e){protocolError=e;child.kill();}
    });
    child.stderr.on('data',data=>{tail=(tail+data).slice(-4096);});
    const halt=()=>child.kill();
    const timer=setTimeout(()=>{timedOut=true;halt();},timeout);
    signal.addEventListener('abort',halt,{once:true});
    const finish=(error)=>{
      clearTimeout(timer);
      signal.removeEventListener('abort',halt);
      if (error) reject(error); else resolve();
    };
    child.on('error',finish);
    child.on('close',code=>{
      if (!protocolError && onLine && code===0) {
        try {ingest(decoder.end()+'\n');} catch(e){protocolError=e;}
      }
      finish(signal.aborted ? signal.reason : timedOut ? Error('local processing timed out') :
        protocolError || (code!==0 ? Error(tail.trim() || 'local processing failed') : null));
    });
  });
}
function fullResult(result) {
  return result?.stage==='complete' && ['cpu','cuda'].includes(result.device) &&
    Number.isFinite(result.duration) && result.model===model && Array.isArray(result.words) &&
    result.words.every(w=>typeof w.text==='string' && w.text.length<=500 &&
      Number.isSafeInteger(w.ms) && w.ms>=0 && (w.end===null || (Number.isSafeInteger(w.end) && w.end>=w.ms)));
}
async function produce(raw,wav,cache,signal,send) {
  let result;
  try {
    const cached=cache?JSON.parse(await readFile(cache,'utf8')):null;
    if (fullResult(cached)) result={...cached,cached:true};
  } catch { /* Missing or damaged entries are regenerated. */ }
  if (result) return result;
  if (!existsSync(python)) throw Error('local speech recognition is not installed.');
  send({stage:'decoding audio'});
  try {
    await run('ffmpeg',[...input(raw),'-map','0:a:0','-vn','-sn','-dn','-t','3601','-ac','1','-ar','16000','-c:a','pcm_s16le','-f','wav',wav],signal,null,180_000);
  } catch (e) {
    if (signal.aborted) throw e;
    throw Error('could not read an audio track from this clip.');
  }
  if ((await stat(wav)).size > 115200128) throw Error('use clips up to 60 minutes.');
  const onLine=event=>{
    if (event.stage==='complete') result=event;
    else send(event);
  };
  const args=[worker,wav,'--model',model];
  const transcribe = forced=>run(python,[...args,...(forced?['--cpu']:[])],signal,onLine,1_200_000);
  try {await transcribe(process.env.CONVERTER_WORD_CPU==='1');}
  catch (error) {
    if (signal.aborted || process.env.CONVERTER_WORD_CPU==='1') throw error;
    send({stage:'retrying on cpu',device:'cpu'});
    await transcribe(true);
  }
  if (!fullResult(result)) throw Error('local speech recognition returned an invalid transcript.');
  if(!cache)return result;
  const temporary=cache+'.'+randomUUID()+'.tmp';
  try {
    await mkdir(root,{recursive:true});
    await writeFile(temporary,JSON.stringify(result),{flag:'wx'});
    if (!signal.aborted) await rename(temporary,cache);
  } catch(error) {
    console.warn('word finder could not save transcript cache:',error.code || 'write failed');
  } finally {await rm(temporary,{force:true}).catch(()=>{});}
  return {...result,cached:false};
}
export async function transcribeLocalFile(raw,signal) {
  const dir=await mkdtemp(join(tmpdir(),'converter-social-transcription-'));
  try{return await produce(raw,join(dir,'speech.wav'),null,signal,()=>{});}
  finally{await rm(dir,{recursive:true,force:true,maxRetries:5,retryDelay:200}).catch(()=>{});}
}
export async function localWordFinder(req,res,origin) {
  const isPreview = req.url.startsWith('/api/word-finder/preview?');
  if (req.method!=='POST' || (req.url!=='/api/word-finder/local' && !isPreview)) return false;
  const fail=(status,error)=>{
    res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});
    res.end(JSON.stringify({error}));
  };
  if (req.headers.origin!==origin || req.headers['x-converter']!=='1') {fail(403,'open word finder in converter o’matic.');return true;}
  if (req.headers['content-type']!=='application/octet-stream') {fail(415,'select an audio or video clip.');return true;}
  const bytes=Number(req.headers['content-length']);
  if (!Number.isSafeInteger(bytes)||bytes<=0||bytes>maxBytes) {fail(413,'choose a nonempty clip up to 2 gb.');return true;}
  const previewParams = isPreview ? new URL(req.url,origin).searchParams : null;
  const ms = previewParams ? Number(previewParams.get('ms')) : 0;
  if (!Number.isSafeInteger(ms) || ms < 0 || ms > 3600000) {fail(400,'invalid preview timestamp.');return true;}
  if(isPreview ? previewing : active) {fail(429,'another local clip is already being processed.');return true;}
  if(isPreview)previewing=true; else active=true;
  const controller=new AbortController();
  const close=()=>controller.abort(Error('transcription cancelled'));
  res.once('close',close);
  const signal=controller.signal;
  let dir, recording=false;
  const send=event=>{if(!res.destroyed&&!signal.aborted)res.write(JSON.stringify(event)+'\n');};
  try {
    dir=await mkdtemp(join(tmpdir(),'converter-local-words-'));
    const raw=join(dir,'source'), wav=join(dir,'speech.wav');
    const hash=createHash('sha256');
    await pipeline(req,new Transform({transform(chunk,_,cb){hash.update(chunk);cb(null,chunk);}}),
      createWriteStream(raw,{flags:'wx'}),{signal});
    if (isPreview) {
      const file=join(dir,'preview.mp4');
      await run('ffmpeg',[...input(raw),'-ss',String(Math.max(0,ms/1000-(previewParams.get('exact')==='1'?0:.55))),'-t','8','-map','0:v:0?','-map','0:a:0',
        '-vf','scale=min(720\\,iw):-2','-pix_fmt','yuv420p','-c:v','libx264','-preset','veryfast','-crf','25',
        '-c:a','aac','-b:a','112k','-movflags','+faststart',file],signal,null,90_000);
      const data=await readFile(file);
      if (!signal.aborted) {
        res.writeHead(200,{'Content-Type':'video/mp4','Content-Length':data.length,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});
        res.end(data);
      }
      return true;
    }
    res.writeHead(200,{'Content-Type':'application/x-ndjson; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});
    res.flushHeaders();
    recording=true;
    const fingerprint=hash.digest('hex');
    const cache=join(root,'words-v1-'+model+'-'+fingerprint+'.json');
    send({...await produce(raw,wav,cache,signal,send),fingerprint});
  } catch(error) {
    if (!signal.aborted&&!res.destroyed) {
      // Do not return local paths or dependency output from ffmpeg or Python.
      const errorText=['local speech recognition is not installed.','use clips up to 60 minutes.',
        'could not read an audio track from this clip.'].includes(error.message)
        ? error.message : 'local transcription could not finish. check the local model or try a shorter clip.';
      if (recording) send({stage:'error',error:errorText});
      else fail(422,errorText);
    }
  } finally {
    if (dir) await rm(dir,{recursive:true,force:true,maxRetries:5,retryDelay:200}).catch(()=>{});
    res.removeListener('close',close);
    if(isPreview)previewing=false; else active=false;
    if (!res.destroyed&&!res.writableEnded) res.end();
  }
  return true;
}
