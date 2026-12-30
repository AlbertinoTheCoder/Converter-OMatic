import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { mkdir, mkdtemp, copyFile, readFile, writeFile, rm, unlink } from 'node:fs/promises';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { setTimeout as pause } from 'node:timers/promises';
import { makeBootstrap } from './build-bootstrap.mjs';

const exec=promisify(execFile);
const temp=await mkdtemp(join(tmpdir(),'converter-transaction-fixture-'));
const installed=join(temp,'app install'),desktop=join(temp,'test desktop'),stage=join(temp,'fixtures');
await mkdir(desktop,{recursive:true});await mkdir(stage,{recursive:true});
const { publicKey,privateKey }=generateKeyPairSync('rsa',{modulusLength:2048,publicKeyEncoding:{type:'spki',format:'pem'},privateKeyEncoding:{type:'pkcs8',format:'pem'}});
const bootstrap=join(temp,'Install.fixture.ps1');
const source=await readFile(new URL('./Install.template.ps1',import.meta.url),'utf8');
await writeFile(bootstrap,makeBootstrap(source,publicKey,{fixture:true}),'utf8');
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const waitFor=async(fn,detail,timeout=30000)=>{const end=Date.now()+timeout;let err;while(Date.now()<end){try{const v=await fn();if(v)return v;}catch(e){err=e;}await pause(100);}
throw new Error('timeout '+detail,{cause:err});};
const assets=new Map(),requests=new Map();
async function zip(id,asset,content,entry){
 const folder=join(stage,asset.replace(/\.[^.]+$/,''));
 await mkdir(folder,{recursive:true});
 for(const [name,value] of Object.entries(content)){
   if(typeof value==='object'&&value.copy)await copyFile(value.copy,join(folder,name));
   else await writeFile(join(folder,name),value);
 }
 const path=join(stage,asset);
 await exec('tar.exe',['-a','-cf',path,'-C',folder,...Object.keys(content)],{windowsHide:true});
 const bytes=await readFile(path);assets.set(asset,bytes);
 return {id,asset,kind:'zip',sha256:sha(bytes),size:bytes.length,...entry&&{entry}};
}
function binary(id,asset,bytes){
 const data=Buffer.from(bytes);
 assets.set(asset,data);
 return {id,asset,kind:'file',sha256:sha(data),size:data.length};
}
const appSource="import{createServer}from'node:http';import{existsSync}from'node:fs';import{join}from'node:path';const busy=()=>existsSync(join(process.env.CONVERTER_DATA_DIR,'fixture-busy'));const t=process.env.CONVERTER_LAUNCH_TOKEN,v=process.env.CONVERTER_APP_VERSION;const s=createServer((q,r)=>{if(q.url==='/health'){r.writeHead(200,{'Content-Type':'text/plain','X-Converter-Version':v});return r.end('converter-omatic-ready')}if(q.headers['x-converter-launch']!==t){r.writeHead(403);return r.end()}if(q.url==='/api/distribution/idle'){r.writeHead(200,{'Content-Type':'application/json'});return r.end(JSON.stringify({idle:!busy()}))}if(q.url==='/api/distribution/shutdown'&&q.method==='POST'){if(busy()){r.writeHead(409);return r.end('busy')}r.end('ok');return s.close(()=>process.exit(0))}r.end(v)});s.listen(Number(process.env.CONVERTER_PORT),'127.0.0.1');";
const a0=await zip('app','app-100.zip',{'server.mjs':appSource});
const a1=await zip('app','app-101.zip',{'server.mjs':appSource+'\n// v1.0.1'});
const a2=await zip('app','app-broken.zip',{'server.mjs':'process.exit(17)'});
const a3=await zip('app','app-slow.zip',{'server.mjs':appSource+'\n// slow'});
const deps=[
 await zip('node','node.zip',{'node.exe':{copy:process.execPath}}),

 await zip('ffmpeg','ffmpeg.zip',{'ffmpeg.exe':'stand-in for transaction test','ffprobe.exe':'stand-in for transaction test'}),
 await zip('python','python.zip',{'python.exe':'stand-in for transaction test'}),
 await zip('models','models.zip',{'realesrgan-x2.onnx':'persistent fixture'}),
 await zip('pyav','pyav.zip',{'fixture.txt':'fixture'}),
 binary('ytdlp','yt-dlp.exe','stand-in'),
 binary('uvr','UVR-MDX-NET-Inst_HQ_3.onnx','stand-in')
];
let release,mode='normal',base;
function setRelease(version,app,delivery='normal'){
 const manifest=Buffer.from(JSON.stringify({schema:1,version,notes:'Fixture notes for '+version,components:[app,...deps]}));
 const signature=Buffer.from(sign('sha256',manifest,privateKey).toString('base64'));
 assets.set('manifest.json',manifest);assets.set('manifest.sig',signature);
 release={tag_name:'v'+version,draft:false,prerelease:false,assets:['manifest.json','manifest.sig',app.asset,...deps.map(x=>x.asset)].map(name=>({name,browser_download_url:base+'/'+name}))};
 mode=delivery;
}
const feed=createServer((q,r)=>{
 const name=q.url.slice(1);requests.set(name,1+(requests.get(name)||0));
 if(name==='node.zip'){r.writeHead(302,{Location:'/upstream-node.zip'});return r.end();}
 if(name==='upstream-node.zip'){const data=assets.get('node.zip');r.writeHead(200,{'Content-Length':data.length});return r.end(data);}
 if(name==='latest'){r.writeHead(200,{'Content-Type':'application/json'});return r.end(JSON.stringify(release));}
 if(!assets.has(name)){r.writeHead(404);return r.end();}
 let bytes=assets.get(name);
 if(name==='manifest.sig'&&mode==='bad-signature'){bytes=Buffer.from(bytes);bytes[0]=bytes[0]===65?66:65;}
 if(name===a2.asset&&mode==='bad-checksum'){bytes=Buffer.from(bytes);bytes[6]^=15;}
 r.writeHead(200,{'Content-Length':bytes.length});
 if(name===a3.asset&&mode==='interrupted'){
  r.write(bytes.subarray(0,20));setTimeout(()=>r.destroy(),80);return;
 }
 if(name===a3.asset&&mode==='slow'){
  r.write(bytes.subarray(0,20));setTimeout(()=>r.end(bytes.subarray(20)),2500).unref();return;
 }
 r.end(bytes);
});
feed.listen(0,'127.0.0.1');await once(feed,'listening');base='http://127.0.0.1:'+feed.address().port;
const powershell=join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe');
const quoted=s=>"'"+s.replaceAll("'","''")+"'";
function launch(mode,extra=''){
 const command="& ([ScriptBlock]::Create([IO.File]::ReadAllText("+quoted(bootstrap)+"))) -Mode "+mode+" -InstallRoot "+quoted(installed)+" -BootstrapPath "+quoted(bootstrap)+" -NoBrowser "+extra;
 const c=spawn(powershell,['-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(command,'utf16le').toString('base64')],{windowsHide:true,env:{...process.env,PATH:join(process.env.SystemRoot,'System32'),PSModulePath:join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','Modules'),CONVERTER_DIST_TEST_DESKTOP:desktop}});
 let output='';c.stdout.on('data',d=>output+=d);c.stderr.on('data',d=>output+=d);
 return new Promise((res,rej)=>{const t=setTimeout(()=>{c.kill();rej(new Error('fixture timed out\\n'+output));},85000);c.on('error',rej);c.on('exit',code=>{clearTimeout(t);setTimeout(()=>res({code,output}),100);});});
}
const read=async folder=>JSON.parse(await readFile(join(installed,folder),'utf8'));
const pointer=()=>read('current.json');
const status=()=>read('state/update.json');
const mark=()=>read('state/backend.json');
async function ensureVersion(v){
 assert.equal((await pointer()).version,v);
 const {port,version}=await mark();
 assert.equal(version,v);
 const x=await fetch('http://127.0.0.1:'+port+'/health');
 assert.equal(x.headers.get('x-converter-version'),v);
}
async function stop(){

 try{const {port,token}=await mark();await fetch('http://127.0.0.1:'+port+'/api/distribution/shutdown',{method:'POST',headers:{'X-Converter-Launch':token}});}catch{}
}
const success=r=>assert.equal(r.code,0,r.output);
const failure=(r,rx)=>{assert.notEqual(r.code,0,r.output);assert.match(r.output,rx);};
try {
 setRelease('1.0.0',a0);
 success(await launch('Install','-FeedUrl '+quoted(base+'/latest')));
 await ensureVersion('1.0.0');
 const first=await mark();
 const originalModelReads=requests.get('models.zip');
 assert.ok((await status()).success);
 const link=join(desktop,"Converter O'Matic.lnk");
 const linkHash=sha(await readFile(link));
 const userData=join(installed,'data');
 await writeFile(join(userData,'settings.json'),JSON.stringify({hardwareAcceleration:false,theme:'lime'}));
 await writeFile(join(userData,'history.json'),JSON.stringify([{name:'for keeps'}]));
 success(await launch('Launch'));
 assert.equal((await mark()).pid,first.pid);
 console.log('fresh no-PATH install via redirects and duplicate launch passed');
 setRelease('1.0.1',a1);
 const busyFlag=join(userData,'fixture-busy');await writeFile(busyFlag,'job active');
 const update=launch('Update');
 await waitFor(async()=>(await status()).stage==='waiting','waiting for active fixture');
 await ensureVersion('1.0.0');
 await unlink(busyFlag);
 success(await update);
 await ensureVersion('1.0.1');
 assert.equal((await read('previous.json')).version,'1.0.0');
 assert.equal(sha(await readFile(link)),linkHash);
 assert.equal(requests.get('models.zip'),originalModelReads);
 const modelRoot=join(installed,'components','models',deps.find(x=>x.id==='models').sha256);
 assert.equal(await readFile(join(modelRoot,'realesrgan-x2.onnx'),'utf8'),'persistent fixture');
 assert.deepEqual(await read('data/settings.json'),{hardwareAcceleration:false,theme:'lime'});
 assert.deepEqual(await read('data/history.json'),[{name:'for keeps'}]);
 assert.notEqual((await mark()).pid,first.pid);
 console.log('active-job drain, 1.0.0 to 1.0.1, restart, backup, shortcut and retained model/settings/history passed');
 setRelease('1.0.2',a2,'bad-signature');
 failure(await launch('Update'),/signature verification failed/i);
 await ensureVersion('1.0.1');
 setRelease('1.0.2',a2,'bad-checksum');
 failure(await launch('Update'),/SHA-256 mismatch/);
 await ensureVersion('1.0.1');
 setRelease('1.0.2',a2);
 failure(await launch('Update'),/previous version restored/i);
 await ensureVersion('1.0.1');
 assert.equal((await status()).stage,'error');
 console.log('invalid signature, corrupted package and failed-start rollback passed');
 setRelease('1.0.2',a3,'interrupted');
 failure(await launch('Update'),/closed|early|unable|unexpected|download/i);
 await ensureVersion('1.0.1');
 setRelease('1.0.2',a3,'slow');
 const count=requests.get(a3.asset)||0;
 const inflight=launch('Update');
 await waitFor(()=>((requests.get(a3.asset)||0)>count),'slow download did not start');
 success(await launch('Cancel'));
 success(await inflight);
 assert.equal((await status()).stage,'cancelled');
 await ensureVersion('1.0.1');
 const stable=await mark();await stop();
 await pause(450);
 await new Promise(resolve=>feed.close(resolve));
 await exec('wscript.exe',[join(installed,'Start.vbs')],{windowsHide:true,timeout:5000});
 await waitFor(async()=>{const m=await mark();return m.pid!==stable.pid&&m.version==='1.0.1';},'launcher did not restart offline');
 await ensureVersion('1.0.1');
 console.log('interruption, cancellation and offline hidden shortcut target passed');
 success(await launch('Uninstall'));
 await assert.rejects(readFile(link),{code:'ENOENT'});
 assert.deepEqual(await read('data/settings.json'),{hardwareAcceleration:false,theme:'lime'});

 assert.deepEqual(await read('data/history.json'),[{name:'for keeps'}]);
 assert.equal(await readFile(join(modelRoot,'realesrgan-x2.onnx'),'utf8'),'persistent fixture');
 console.log('uninstaller kept user data and model cache');
}finally{
 await stop();
 if(feed.listening)await new Promise(resolve=>feed.close(resolve));
 if(temp.startsWith(join(tmpdir(),'converter-transaction-fixture-')))await rm(temp,{recursive:true,force:true,maxRetries:4,retryDelay:200});
}

