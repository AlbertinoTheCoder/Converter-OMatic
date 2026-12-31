import {createPublicKey,timingSafeEqual,verify,randomUUID} from 'node:crypto';
import {spawn} from 'node:child_process';
import fs from 'node:fs';
import {mkdir,readFile,writeFile,rename,stat,copyFile,rm} from 'node:fs/promises';
import {pipeline} from 'node:stream/promises';
import {basename,join} from 'node:path';

export const installed=process.env.CONVERTER_RELEASE_MODE==='1'&&!!process.env.CONVERTER_INSTALL_ROOT&&!!process.env.CONVERTER_DATA_DIR;
const root=process.env.CONVERTER_INSTALL_ROOT;
const data=process.env.CONVERTER_DATA_DIR;
export const version=process.env.CONVERTER_APP_VERSION||'development';
const token=process.env.CONVERTER_LAUNCH_TOKEN||'';
const cookieFreeFeed='https://api.github.com/repos/AlbertinoTheCoder/Converter-OMatic/releases';
let result={state:'idle'},check,launching,activeFiles=0;
const semver=/^v?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;
export function compareVersions(a,b){
 const parse=s=>{const m=semver.exec(s);if(!m||m[4]?.split('.').some(p=>/^0\d+$/.test(p)))throw Error('invalid version');return m;};
 const x=parse(a),y=parse(b);
 for(let i=1;i<=3;i++){const left=BigInt(x[i]),right=BigInt(y[i]);if(left!==right)return left>right?1:-1;}
 if(x[4]===y[4])return 0;if(!x[4])return 1;if(!y[4])return -1;
 const l=x[4].split('.'),r=y[4].split('.');
 for(let i=0;i<Math.max(l.length,r.length);i++){
  if(l[i]===r[i])continue;if(l[i]==null)return -1;if(r[i]==null)return 1;
  const n=/^\d+$/.test(l[i]),m=/^\d+$/.test(r[i]);
  if(n&&m)return BigInt(l[i])>BigInt(r[i])?1:-1;
  if(n!==m)return n?-1:1;
  return l[i]>r[i]?1:-1;
 }
 return 0;
}
const localFeed=()=>{try{if(process.env.CONVERTER_DIST_TEST_FEED!=='1')return null;const u=new URL(process.env.CONVERTER_DIST_FEED||'');if(u.protocol==='http:'&&u.hostname==='127.0.0.1'&&!u.username&&!u.password)return u;}catch{}return null;};
export const busyRelease=()=>activeFiles>0;
const read=async p=>{try{return JSON.parse((await readFile(p,'utf8')).replace(/^\uFEFF/,''));}catch{return null;}};
const pref=()=>read(join(data,'update-preferences.json'));
const json=(res,status,value)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify(value));};
const equals=(a,b)=>{if(typeof a!=='string'||!b)return false;const x=Buffer.from(a),y=Buffer.from(b);return x.length===y.length&&timingSafeEqual(x,y);};
const allowed=(u,local)=>{const a=new URL(u);return local?a.origin===local.origin:a.protocol==='https:'&&['github.com','api.github.com','release-assets.githubusercontent.com','objects.githubusercontent.com'].includes(a.hostname)&&!a.username&&!a.password;};
async function get(url,local,max,redirects=0){
 if(!allowed(url,local)||redirects>5)throw Error('unapproved release URL');
 const r=await fetch(url,{headers:{'user-agent':'Converter-OMatic','accept':'application/vnd.github+json'},signal:AbortSignal.timeout(9000),redirect:'manual'});
 if(r.status>=300&&r.status<400&&r.headers.get('location')){await r.body?.cancel();return get(new URL(r.headers.get('location'),url).href,local,max,redirects+1);}
 if(!r.ok||!r.body)throw Error('release server unavailable');
 let size=0;const chunks=[];for await(const chunk of r.body){size+=chunk.length;if(size>max)throw Error('release response is too large');chunks.push(chunk);}
 return Buffer.concat(chunks);
}
export function authenticManifest(bytes,sig,pem,expected){
 if(!/^[A-Za-z0-9+/]+={0,2}$/.test(sig.trim())||!verify('sha256',bytes,createPublicKey(pem),Buffer.from(sig.trim(),'base64')))throw Error('release signature did not verify');
 const m=JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/,''));
 if(m.schema!==1||compareVersions(m.version,expected)!==0||!Array.isArray(m.components)||m.components.length<1||m.components.length>16||m.components.some(x=>typeof x.id!=='string'||!(/^[a-z0-9-]+$/.test(x.id))||!(/^[0-9a-f]{64}$/.test(x.sha256))||!Number.isSafeInteger(x.size)||x.size<=0)||new Set(m.components.map(x=>x.id)).size!==m.components.length)throw Error('invalid signed manifest');
 return m;
}
export async function detectUpdate(){
 if(!installed)return;
 if(check)return check;
 check=(async()=>{
  result={state:'checking'};
  try{
   const wants=!!(await pref())?.prerelease,local=localFeed();
   const url=local?.href??(cookieFreeFeed+(wants?'?per_page=30':'/latest'));
   const raw=JSON.parse((await get(url,local,1_000_000)).toString('utf8'));
   const records=(Array.isArray(raw)?raw:[raw]).filter(x=>!x.draft&&(wants||!x.prerelease)&&typeof x.tag_name==='string'&&semver.test(x.tag_name)&&(wants||!semver.exec(x.tag_name)[4]));
   records.sort((a,b)=>compareVersions(b.tag_name,a.tag_name));
   const newest=records[0];
   if(!newest||compareVersions(newest.tag_name,version)<=0){result={state:'current'};return;}
   const find=n=>newest.assets?.find(x=>x.name===n)?.browser_download_url;
   const manifest=find('manifest.json'),sig=find('manifest.sig');
   if(!manifest||!sig)throw Error('signed manifest is missing');
   const [bytes,signature,pem,current]=await Promise.all([get(manifest,local,200_000),get(sig,local,4096),process.env.CONVERTER_RELEASE_KEY_N&&process.env.CONVERTER_RELEASE_KEY_E ? createPublicKey({format:'jwk',key:{kty:'RSA',n:Buffer.from(process.env.CONVERTER_RELEASE_KEY_N,'base64').toString('base64url'),e:Buffer.from(process.env.CONVERTER_RELEASE_KEY_E,'base64').toString('base64url')}}).export({format:'pem',type:'spki'}) : readFile(new URL('./release-public-key.pem',import.meta.url),'utf8'),read(join(root,'current.json'))]);
   const m=authenticManifest(bytes,signature.toString('ascii'),pem,newest.tag_name);
   const fullBytes=m.components.reduce((s,x)=>s+x.size,0);
   let downloadBytes=0;
   for(const c of m.components){try{if((await stat(join(root,'components',c.id,c.sha256))).isDirectory())continue;}catch{}downloadBytes+=c.size;}
   result={state:'available',version:m.version,notes:String(m.notes||'').slice(0,20000),size:downloadBytes,fullBytes};
  }catch{result={state:'offline',message:'could not verify updates. the local tools still work.'};}
 })().finally(()=>{check=null;});
 return check;
}
const indexPath=()=>join(data,'media-history');
const storedName=n=>String(n||'media').replace(/[\/\\<>:"|?*\u0000-\u001f]/g,'_').replace(/[. ]+$/,'').slice(0,150)||'media';
async function persist({name,source,stream}){
 if(!installed||process.argv.includes('--phone'))return null;
 const folder=indexPath(),id=randomUUID(),media=join(folder,id+'.media'),note=join(folder,id+'.json');
 await mkdir(folder,{recursive:true});
 try{
  if(source)await copyFile(source,media,fs.constants.COPYFILE_EXCL);
  else await pipeline(stream,fs.createWriteStream(media,{flags:'wx'}));
  const size=(await stat(media)).size;
  if(!size)throw Error('empty media history entry');
  const item={id,name:storedName(name),size,at:Date.now(),href:'/api/distribution/history/'+id};
  await writeFile(note+'.tmp',JSON.stringify(item),'utf8');
  await rename(note+'.tmp',note);return item;
 }catch(e){await Promise.allSettled([rm(media,{force:true}),rm(note+'.tmp',{force:true})]);throw e;}
}
export async function archiveOutput(source,name){
 try{return await persist({source,name});}catch(e){console.warn('session output could not be archived:',e.code||e.message);return null;}
}
async function history(){
 const folder=indexPath();
 let files;try{files=await fs.promises.readdir(folder);}catch{return [];}
 const clear=(await read(join(folder,'clear.json')))?.at||0;
 const rows=await Promise.all(files.filter(x=>/^[0-9a-f-]{36}\.json$/.test(x)).map(x=>read(join(folder,x))));
 return rows.filter(x=>x&&x.at>clear).sort((a,b)=>b.at-a.at).slice(0,200);
}
async function atomicJson(p,v){await mkdir(data,{recursive:true});const tmp=p+'.'+randomUUID()+'.tmp';await writeFile(tmp,JSON.stringify(v),'utf8');await rename(tmp,p);}
function fireUpdater(mode){
 return new Promise((resolve,reject)=>{
  const exe=join(process.env.SystemRoot||'C:\\Windows','System32','wscript.exe');
  const child=spawn(exe,[join(root,'Start.vbs'),mode],{windowsHide:true,detached:true,stdio:'ignore'});
  child.once('error',reject);child.once('spawn',()=>{child.unref();resolve();});
 });
}
export async function distribution(req,res,{origin,isIdle,shutdown}){
 const route=req.url?.split('?')[0];if(!installed||!route?.startsWith('/api/distribution/'))return false;
 const verb=req.method,key=route.slice('/api/distribution/'.length);
 const respond=(s,x)=>{json(res,s,x);return true;};
 if(key==='idle'||key==='shutdown'){
  if(req.headers.origin||!equals(req.headers['x-converter-launch'],token))return respond(403,{error:'invalid launcher request'});
  if(key==='idle'&&verb==='GET')return respond(200,{idle:isIdle(),version});
  if(key==='shutdown'&&verb==='POST'){
   if(!isIdle())return respond(409,{error:'media jobs are running'});
   shutdown(()=>respond(200,{ok:true}));return true;
  }
  return respond(405,{error:'invalid method'});
 }
 if(verb!=='GET'&&(req.headers.origin!==origin||req.headers['x-converter']!=='1'))return respond(403,{error:'invalid local request'});
 try{
  if(key==='status'&&verb==='GET'){
   const progressFile=join(root,'state','update.json');
   const installStatus=await read(progressFile);
   if(installStatus)installStatus.updatedAt=(await stat(progressFile).catch(()=>null))?.mtimeMs;
   return respond(200,{version,update:result,installStatus,prerelease:!!(await pref())?.prerelease});
  }
  if(key==='check'&&verb==='POST'){void detectUpdate();return respond(202,{ok:true});}
  if(key==='prerelease'&&verb==='POST'){let s='';for await(const ch of req){s+=ch;if(s.length>256)throw Error('invalid setting');}const p=JSON.parse(s);if(typeof p.prerelease!=='boolean')throw Error('invalid setting');await atomicJson(join(data,'update-preferences.json'),p);void detectUpdate();return respond(200,{ok:true});}
  if(key==='install'&&verb==='POST'){
   if(result.state!=='available')return respond(409,{error:'no verified update is available'});
   const info=await read(join(root,'state','update.json'));
   if(launching||info&&['checking','downloading','verifying','extracting','waiting','installing','restarting'].includes(info.stage))return respond(409,{error:'an update is already running'});
   launching=true;
   try{await fireUpdater('update');}finally{const timer=setTimeout(()=>{launching=false;},3000);timer.unref();}
   return respond(202,{ok:true});
  }
  if(key==='cancel'&&verb==='POST'){
   const s=await read(join(root,'state','update.json'));if(!s?.cancellable)return respond(409,{error:'this stage cannot be cancelled'});
   await fireUpdater('cancel');return respond(202,{ok:true});
  }
  if(key==='history'&&verb==='GET')return respond(200,{records:await history()});
  if(key==='history/clear'&&verb==='POST'){await mkdir(indexPath(),{recursive:true});await atomicJson(join(indexPath(),'clear.json'),{at:Date.now()});return respond(200,{ok:true});}
  if(key==='history'&&verb==='POST'){
   const filename=storedName(decodeURIComponent(req.headers['x-filename']||'media'));
   if(!/\.(png|webp|gif|zip)$/i.test(filename))return respond(400,{error:'only image and sprite exports use this endpoint'});
   let count=0;async function* limit(){for await(const chunk of req){count+=chunk.length;if(count>136*1024*1024)throw Error('export exceeds archive limit');yield chunk;}}
   activeFiles++;
   try{return respond(201,await persist({name:filename,stream:limit()}));}finally{activeFiles--;}
  }
  const m=/^history\/([0-9a-f-]{36})$/.exec(key);
  if(m&&verb==='GET'){
   const note=await read(join(indexPath(),m[1]+'.json'));if(!note)return respond(404,{error:'history item not found'});
   const path=join(indexPath(),m[1]+'.media'),s=await stat(path);
   res.writeHead(200,{'Content-Type':'application/octet-stream','Content-Length':s.size,'X-Content-Type-Options':'nosniff','Content-Disposition':"attachment; filename*=UTF-8''"+encodeURIComponent(note.name)});
   await pipeline(fs.createReadStream(path),res);return true;
  }
  return respond(404,{error:'not found'});
 }catch(e){if(!res.headersSent&&!res.destroyed)return respond(400,{error:e.message});return true;}
}