import {createHash,randomUUID} from 'node:crypto';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {createReadStream} from 'node:fs';
import {copyFile,mkdir,mkdtemp,readdir,readFile,rename,rm,stat,utimes,writeFile} from 'node:fs/promises';
import {homedir,tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {pipeline} from 'node:stream/promises';
import {transcribeLocalFile} from './word-finder-local.mjs';

const hosts={
 tiktok:new Set(['tiktok.com','www.tiktok.com','m.tiktok.com','vm.tiktok.com','vt.tiktok.com']),
 instagram:new Set(['instagram.com','www.instagram.com','m.instagram.com','instagr.am','www.instagr.am']),
 facebook:new Set(['facebook.com','www.facebook.com','m.facebook.com','web.facebook.com','mbasic.facebook.com','fb.watch','fb.com','www.fb.com'])
};
const publicId='[A-Za-z0-9_-]{1,120}';
const digits='[0-9]{1,30}';
export function socialLink(value) {
 try {
  const u=new URL(String(value).trim());
  if(u.protocol!=='https:'||u.port||u.username||u.password||u.pathname.length>320)return null;
  const {hostname:h,pathname:p}=u;
  if(hosts.tiktok.has(h)) {
   if(/^(vm|vt)\.tiktok\.com$/.test(h)&&new RegExp('^/'+publicId+'/?$').test(p))
    return {platform:'tiktok',url:'https://'+h+p.replace(/\/?$/,'/')};
   if(new RegExp('^/t/'+publicId+'/?$').test(p))
    return {platform:'tiktok',url:'https://www.tiktok.com'+p.replace(/\/?$/,'/')};
   if(new RegExp('^/@[A-Za-z0-9._]{1,60}/video/'+digits+'/?$').test(p))
    return {platform:'tiktok',url:'https://www.tiktok.com'+p.replace(/\/$/,'')};
  }
  if(hosts.instagram.has(h)) {
   const m=p.match(new RegExp('^/(?:[A-Za-z0-9._]{1,60}/)?(reels?|p|tv)/('+publicId+')/?$'));
   if(m)return {platform:'instagram',url:'https://www.instagram.com/'+(m[1]==='reels'?'reel':m[1])+'/'+m[2]+'/'};
  }
  if(hosts.facebook.has(h)) {
   if(h==='fb.watch'&&new RegExp('^/'+publicId+'/?$').test(p))
    return {platform:'facebook',url:'https://fb.watch'+p.replace(/\/?$/,'/')};
   if(/^\/(?:watch\/?|video\.php)$/.test(p)&&new RegExp('^'+digits+'$').test(u.searchParams.get('v')||''))
    return {platform:'facebook',url:'https://www.facebook.com/watch/?v='+u.searchParams.get('v')};
   if(new RegExp('^/(?:reel/'+digits+'|share/[rv]/'+publicId+'|(?:[A-Za-z0-9._-]{1,100}/)?videos/'+digits+')/?$').test(p))
    return {platform:'facebook',url:'https://www.facebook.com'+p.replace(/\/?$/,'/')};
  }
 }catch{}
 return null;
}
export function byteRange(header,size) {
 if(!Number.isSafeInteger(size)||size<=0)return null;
 if(!header)return {start:0,end:size-1,status:200};
 const m=/^bytes=(\d*)-(\d*)$/.exec(header);
 if(!m||(!m[1]&&!m[2]))return null;
 const a=Number(m[1]), b=m[2]?Number(m[2]):size-1;
 if(!Number.isSafeInteger(a)||!Number.isSafeInteger(b))return null;
 const start=m[1]?a:Math.max(0,size-b);
 const end=m[1]?Math.min(b,size-1):size-1;
 return start<=end?{start,end,status:206}:null;
}
const command=promisify(execFile);
const tool=process.env.CONVERTER_YTDLP || fileURLToPath(new URL('./yt-dlp.exe',import.meta.url));
const extractors={tiktok:'TikTok,vm.tiktok',instagram:'Instagram,InstagramIOS',facebook:'facebook,facebook:reel'};
const maxClipBytes=64*1024*1024;
const ageLimit=7*24*60*60*1000;
const maxMediaFiles=24, maxMediaBytes=256*1024*1024;
const maxTranscriptFiles=500, maxTranscriptBytes=128*1024*1024;
const hex=/^[0-9a-f]{64}$/;
const root=process.env.CONVERTER_WORD_WEB_CACHE || join((process.env.CONVERTER_DATA_DIR && join(process.env.CONVERTER_DATA_DIR,'word-finder-cache')) || process.env.CONVERTER_WORD_CACHE || join(process.env.LOCALAPPDATA || homedir(),"Converter O'Matic",'word-finder'),'web-v1');
const model=process.env.CONVERTER_WORD_MODEL==='base'?'base':'small';

const facebookShortLink=(url)=>/^https:\/\/(?:fb\.watch\/|www\.facebook\.com\/share\/)/.test(url);
async function resolveFacebookShare(url,signal) {
 // fb.watch and /share/ are redirect-only and don't extract without yt-dlp's generic handler.
 // Follow only validated Facebook targets, never arbitrary websites or login redirects.
 for(let i=0;i<4;i++){
  const r=await fetch(url,{redirect:'manual',signal:AbortSignal.any([signal,AbortSignal.timeout(12000)])});
  await r.body?.cancel();
  const loc=r.headers.get('location');
  if(r.status<300||r.status>399||!loc)break;
  const destination=socialLink(new URL(loc,url).href);
  if(destination?.platform!=='facebook')break;
  url=destination.url;
  if(!facebookShortLink(url))return url;
 }
 throw Error('Facebook did not provide a public video through this share link.');
}
async function acquire(link,dir,signal) {
 const opts={cwd:dir,signal,timeout:180_000,maxBuffer:2*1024*1024,windowsHide:true};
 const name={tiktok:'TikTok',instagram:'Instagram',facebook:'Facebook'}[link.platform];
 let result;
 try{
  const sourceUrl=link.platform==='facebook'&&facebookShortLink(link.url)
   ? await resolveFacebookShare(link.url,signal) : link.url;
  result=await command(tool,['--ignore-config','--no-playlist','--no-warnings','--no-cache-dir',
   '--use-extractors',extractors[link.platform],'--socket-timeout','15','--retries','1','--fragment-retries','1',
   '-f','bestaudio/best','--match-filter','duration <=? 3600 & !is_live',
   '--max-filesize','64M','--no-simulate','--print','after_move:%(id)j\t%(title)j',
   '-o','source.%(ext)s','--',sourceUrl],opts);
 }catch(e){
  if(signal.aborted)throw signal.reason;
  throw Error(name+' did not provide playable audio. Try a public video that opens without signing in.');
 }
 const source=(await readdir(dir)).find(n=>/^source\.(?:mp4|m4a|webm|mp3|wav|ogg|opus|mkv|aac|mov)$/i.test(n));
 if(!source)throw Error('No usable audio was found. Try a public video up to 60 minutes and 64 MB of source media.');
 const raw=join(dir,source), file=await stat(raw);
 if(!file.size||file.size>maxClipBytes)throw Error('This source is too large for Word Finder.');
 let id,title;
 try{[id,title]=result.stdout.trim().split('\t',2).map(s=>JSON.parse(s));}catch{}
 const audio=join(dir,'preview.mp3');
 try {
  await command('ffmpeg',['-nostdin','-v','error','-protocol_whitelist','file','-format_whitelist',
   'mov,mp4,m4a,3gp,3g2,mj2,matroska,webm,wav,mp3,flac,ogg,aac,mpegts','-i',raw,'-map','0:a:0','-vn','-sn','-dn',
   '-t','3601','-c:a','libmp3lame','-b:a','64k','-ac','1',audio],opts);
 }catch(e) {
  if(signal.aborted)throw signal.reason;
  throw Error('This public clip has no audio track Word Finder can read.');
 }
 return {id,title,raw,audio};
}
async function trimDirectory(path,key,extension,limitBytes,limitFiles,ttl) {
 let names;
 try{names=await readdir(path);}catch{return;}
 const entries=(await Promise.all(names.filter(n=>n.endsWith(extension)&&hex.test(n.slice(0,-extension.length))).map(async n=>{
  try{const x=await stat(join(path,n));return {n,size:x.size,at:x.mtimeMs};}catch{return null;}
 }))).filter(Boolean).sort((a,b)=>b.at-a.at);
 let total=0,count=0;
 for(const e of entries){
  if(e.n===key+extension||(count<limitFiles&&total+e.size<=limitBytes&&Date.now()-e.at<=ttl)){total+=e.size;count++;continue;}
  await rm(join(path,e.n),{force:true}).catch(()=>{});
 }
}
const validCache=data=>data&&typeof data.id==='string'&&typeof data.title==='string'&&Array.isArray(data.words)&&data.words.length;
const touch=path=>{const now=new Date();return utimes(path,now,now).catch(()=>{});};
export function createTranscriptCache(namespace,cacheRoot=root) {
 const dir=join(cacheRoot,namespace);
 const keyFor=value=>createHash('sha256').update(value).digest('hex');
 return {
  async get(value){
   const key=keyFor(value),path=join(dir,key+'.json');
   try{
    if((await stat(path)).size>16*1024*1024)return null;
    const cached=JSON.parse(await readFile(path,'utf8'));
    if(!Array.isArray(cached?.words)||!cached.words.length)return null;
    await touch(path);
    return cached;
   }catch{return null;}
  },
  async set(value,result){
   const key=keyFor(value),path=join(dir,key+'.json');
   const tmp=join(dir,key+'.'+randomUUID()+'.tmp');
   try{
    await mkdir(dir,{recursive:true});
    await writeFile(tmp,JSON.stringify(result),{flag:'wx'});
    await rename(tmp,path);
    await trimDirectory(dir,key,'.json',maxTranscriptBytes,maxTranscriptFiles,Infinity);
   }catch{ /* a result is still useful if the cache cannot be written */ }
   finally{await rm(tmp,{force:true}).catch(()=>{});}
  }
 };
}
export function createSocialFinder({cacheRoot=root,download=acquire,transcribe=transcribeLocalFile,temporaryRoot=tmpdir()}={}) {
 const leases=new Map();
 const mediaRoot=join(cacheRoot,'audio');
 const transcripts=createTranscriptCache('transcripts',cacheRoot);
 const mediaPath=key=>join(mediaRoot,key+'.mp3');
 const requestKey=(link)=>createHash('sha256').update(model+'\n'+link.url).digest('hex');
 async function lookup(link,signal){
  const key=requestKey(link);
  const audio=mediaPath(key);
  let result=await transcripts.get(key),hasAudio=false;
  if(!validCache(result))result=null;
  try {const file=await stat(audio);hasAudio=file.isFile()&&file.size>0&&Date.now()-file.mtimeMs<=ageLimit;}catch{}
  if(!result||!hasAudio){
   const work=await mkdtemp(join(temporaryRoot,'converter-social-'));
   try {
    let source;
    try{source=await download(link,work,signal);}
    catch(e){if(!result||signal.aborted)throw e;}
    if(source){
     if(!result){
      let words;
      try{words=(await transcribe(source.raw,signal)).words;}
      catch(e){if(signal.aborted)throw signal.reason;throw Error('Local transcription could not finish. Check that the local speech model is installed.');}
      if(!Array.isArray(words)||!words.length)throw Error('No intelligible speech with word timestamps was found.');
      const label={tiktok:'TikTok',instagram:'Instagram',facebook:'Facebook'}[link.platform];
      const id=typeof source.id==='string'&&/^[A-Za-z0-9_.-]{1,200}$/.test(source.id)?source.id:key;
      const title=typeof source.title==='string'&&source.title.trim()?source.title.trim().slice(0,200):label+' video';
      result={id,title,words};
      await transcripts.set(key,result);
     }
     if(source.audio&&!hasAudio){
      try{
       await mkdir(mediaRoot,{recursive:true});
       const tmp=join(mediaRoot,key+'.'+randomUUID()+'.tmp');
       try{await copyFile(source.audio,tmp);await rename(tmp,audio);hasAudio=true;}
       finally{await rm(tmp,{force:true}).catch(()=>{});}
      }catch{ /* transcript can be used without the optional preview */ }
     }
    }
   }finally{await rm(work,{recursive:true,force:true,maxRetries:5,retryDelay:200}).catch(()=>{});}
  }

  let previewUrl=null;
  if(hasAudio){
   await touch(audio);
   await trimDirectory(mediaRoot,key,'.mp3',maxMediaBytes,maxMediaFiles,ageLimit);
   const id=randomUUID();
   leases.set(id,{key,expires:Date.now()+6*60*60*1000});
   for(const [token,lease] of leases)if(lease.expires<Date.now()||leases.size>256)leases.delete(token);
   previewUrl='/api/word-finder/media/'+id;
  }
  return {...result,platform:link.platform,url:link.url,source:'local',previewUrl};
 }
 async function media(req,res){
  if(!['GET','HEAD'].includes(req.method))return false;
  const m=/^\/api\/word-finder\/media\/([0-9a-f-]{36})$/i.exec(req.url||'');
  if(!m)return false;
  const lease=leases.get(m[1]);
  if(!lease||lease.expires<Date.now()){res.writeHead(404);res.end();return true;}
  const path=mediaPath(lease.key);
  let file;try{file=await stat(path);}catch{res.writeHead(404);res.end();return true;}
  const range=byteRange(req.headers.range,file.size);
  if(!range){
   res.writeHead(416,{'Content-Range':'bytes */'+file.size,'Accept-Ranges':'bytes','Cache-Control':'no-store'});res.end();return true;
  }
  const {start,end,status}=range;
  res.writeHead(status,{'Content-Type':'audio/mpeg','Content-Length':end-start+1,'Accept-Ranges':'bytes',
   'Cache-Control':'no-store','Cross-Origin-Resource-Policy':'same-origin','X-Content-Type-Options':'nosniff',
   ...(status===206?{'Content-Range':'bytes '+start+'-'+end+'/'+file.size}:{})});
  if(req.method==='HEAD')res.end();
  else await pipeline(createReadStream(path,{start,end}),res).catch(()=>{});
  return true;
 }
 return {lookup,media};
}
