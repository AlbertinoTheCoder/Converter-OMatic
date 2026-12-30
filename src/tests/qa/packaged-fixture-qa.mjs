import fs from 'node:fs';
import {generateKeyPairSync,sign,createHash} from 'node:crypto';
import {spawn} from 'node:child_process';
import http from 'node:http';
import assert from 'node:assert/strict';
import {mkdir,mkdtemp,readFile,writeFile,rm,stat} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {resolve,join} from 'node:path';
import {makeBootstrap} from '../../installer/build-bootstrap.mjs';
const zipRoot=resolve(process.argv[2]||'assets'),external=resolve(process.argv[3]||'upstream'),out=process.argv[4]&&resolve(process.argv[4]);
const tmp=await mkdtemp(join(tmpdir(),'converter-real-signed-fixture-'));
const installed=join(tmp,'installed'),desktop=join(tmp,'desktop');
await mkdir(desktop,{recursive:true});
const {publicKey,privateKey}=generateKeyPairSync('rsa',{modulusLength:2048,publicKeyEncoding:{format:'pem',type:'spki'},privateKeyEncoding:{format:'pem',type:'pkcs8'}});
const main=JSON.parse((await readFile(join(zipRoot,'manifest.json'),'utf8')).replace(/^\uFEFF/,''));
const assets=new Map();
for(const c of main.components){const path=join(c.url?external:zipRoot,c.asset);await stat(path);assets.set(c.asset,path);}
const sha=x=>createHash('sha256').update(x).digest('hex');
const app=main.components.find(x=>x.id==='app');
const updateAsset='candidate-v1.0.1-app.zip';assets.set(updateAsset,assets.get(app.asset));
let latest='1.0.0';const touched=new Map();
function manifest(v){return Buffer.from(JSON.stringify({schema:1,version:v,notes:'Full packaged fixture '+v,components:main.components.map(c=>{const x={...c};delete x.url;if(c.id==='app'&&v!=='1.0.0')x.asset=updateAsset;return x;})}));}
const feed=http.createServer((req,res)=>{
 const link='http://127.0.0.1:'+feed.address().port;
 if(req.url==='/latest'){
   const names=['manifest.json','manifest.sig',...assets.keys()];
   return res.end(JSON.stringify({tag_name:'v'+latest,draft:false,prerelease:false,assets:names.map(name=>({name,browser_download_url:link+'/'+latest+'/'+name}))}));
 }
 const [,v,name]=req.url.split('/');
 if(name==='manifest.json')return res.end(manifest(v));
 if(name==='manifest.sig')return res.end(sign('sha256',manifest(v),privateKey).toString('base64'));
 const path=assets.get(name);if(!path){res.writeHead(404);return res.end();}
 touched.set(name,(touched.get(name)||0)+1);
 res.writeHead(200,{'Content-Type':'application/octet-stream','Content-Length':fs.statSync(path).size});
 fs.createReadStream(path).pipe(res);
});
await new Promise(r=>feed.listen(0,'127.0.0.1',r));
const bootstrap=join(tmp,'Test-Install.ps1');
await writeFile(bootstrap,makeBootstrap(await readFile(new URL('../../installer/Install.template.ps1',import.meta.url),'utf8'),publicKey,{fixture:true}),'utf8');
const x86=process.env.SystemRoot||'C:\\Windows';
const env={...process.env,PATH:join(x86,'System32')+';'+x86,CONVERTER_DIST_TEST_DESKTOP:desktop};
const input=(p)=>"'"+p.replaceAll("'","''")+"'";
function command(exe,args,cmdEnv=env){
 return new Promise((ok,no)=>{
  const child=spawn(exe,args,{env:cmdEnv,windowsHide:true,stdio:['ignore','pipe','pipe']});
  let txt='';child.stdout.on('data',x=>{txt+=x;process.stdout.write(x);});child.stderr.on('data',x=>{txt+=x;process.stderr.write(x);});
  const t=setTimeout(()=>{child.kill();no(Error('fixture timed out'))},10*60*1000);t.unref();
  child.on('error',no);child.on('exit',code=>{clearTimeout(t);setTimeout(()=>{child.stdout.destroy();child.stderr.destroy();if(code)no(Error('fixture failed: '+txt.slice(-1000)));else ok(txt);},80);});
 });
}
const run=(mode,extra='')=>{
 const code="& ([ScriptBlock]::Create([IO.File]::ReadAllText("+input(bootstrap)+"))) -Mode "+mode+" -InstallRoot "+input(installed)+" -BootstrapPath "+input(bootstrap)+" -NoBrowser "+extra;
 return command(join(x86,'System32','WindowsPowerShell','v1.0','powershell.exe'),['-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(code,'utf16le').toString('base64')]);
};
const state=async()=>JSON.parse((await readFile(join(installed,'state','backend.json'),'utf8')).replace(/^\uFEFF/,''));
try{
 await run('Install',"-FeedUrl 'http://127.0.0.1:"+feed.address().port+"/latest'");
 let actual=await state();assert.equal(actual.version,'1.0.0');
 const first=await readFile(join(desktop,"Converter O'Matic.lnk"));assert.ok(first.length>100);
 await command(process.execPath,[fileURLToPath(new URL('./packaged-app-qa.mjs',import.meta.url)),installed]);
 const before=touched.get(main.components.find(x=>x.id==='models').asset),data=join(installed,'data'),history=await fetch('http://127.0.0.1:'+actual.port+'/api/distribution/history').then(r=>r.json());
 assert.ok(history.records.length>=8);
 await writeFile(join(data,'test-preserve.txt'),'unchanged');
 latest='1.0.1';await run('Update');
 actual=await state();assert.equal(actual.version,'1.0.1');
 assert.equal(await readFile(join(data,'test-preserve.txt'),'utf8'),'unchanged');
 const after=await fetch('http://127.0.0.1:'+actual.port+'/api/distribution/history').then(r=>r.json());
 assert.equal(after.records.length,history.records.length);
 assert.equal(touched.get(main.components.find(x=>x.id==='models').asset),before);
 assert.equal(sha(await readFile(join(desktop,"Converter O'Matic.lnk"))),sha(first));
 console.log('real packaged install + v1.0.0→v1.0.1 update, preserved media history and models, desktop link unchanged');
 if(out)await writeFile(out,JSON.stringify({result:'pass',history:after.records.length,version:actual.version}));
}catch(e){if(out)await writeFile(out,JSON.stringify({result:'failed',error:e.message}));throw e;}
finally{
 try{const b=await state();await fetch('http://127.0.0.1:'+b.port+'/api/distribution/shutdown',{method:'POST',headers:{'X-Converter-Launch':b.token}});}catch{}
 feed.closeAllConnections();await new Promise(r=>feed.close(r));await rm(tmp,{recursive:true,force:true,maxRetries:5,retryDelay:500}).catch(()=>{});
}