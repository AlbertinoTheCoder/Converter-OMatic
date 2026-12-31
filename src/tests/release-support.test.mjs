import assert from 'node:assert/strict';
import test from 'node:test';
import {generateKeyPairSync,sign} from 'node:crypto';
import {spawn} from 'node:child_process';
import http from 'node:http';
import {mkdtemp,mkdir,readFile,rm,writeFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {setTimeout as wait} from 'node:timers/promises';
import {compareVersions,authenticManifest} from '../app/release-support.mjs';
const {privateKey,publicKey}=generateKeyPairSync('rsa',{modulusLength:2048});
const pub=publicKey.export({format:'pem',type:'spki'});
const jwk=publicKey.export({format:'jwk'});
const buildVersion='1.0.1';
const m={schema:1,version:buildVersion,notes:'release notes fixture',components:[{id:'app',asset:'converter-app.zip',sha256:'a'.repeat(64),size:8192}]};
const bytes=Buffer.from(JSON.stringify(m));
const signature=sign('sha256',bytes,privateKey).toString('base64');
test('semver sorts numeric parts and stable sorts above any prerelease',()=>{
 assert.equal(compareVersions('v1.0.1','1.0.0'),1);assert.equal(compareVersions('1.0.10','1.0.9'),1);
 assert.equal(compareVersions('1.0.1-beta.11','1.0.1-beta.2'),1);assert.equal(compareVersions('1.0.1-beta.11','1.0.1'),-1);
 assert.equal(compareVersions('1.0.1+build1','1.0.1+build2'),0);assert.throws(()=>compareVersions('1.0.1-01','1.0.1'));
});
test('manifest cryptographically binds both release version and bytes',()=>{
 assert.equal(authenticManifest(bytes,signature,pub,'v1.0.1').version,buildVersion);
 assert.throws(()=>authenticManifest(Buffer.concat([bytes,Buffer.from(' ')]),signature,pub,'v1.0.1'),/signature/);
 assert.throws(()=>authenticManifest(bytes,signature,pub,'v1.0.2'),/manifest/);
});
test('installed backend detects signed release, refuses unauthenticated shutdown, and preserves output history/settings across restart',async()=>{
 const root=await mkdtemp(join(tmpdir(),'converter-release-support-')),data=join(root,'data'),state=join(root,'state'),port=26540,origin='http://127.0.0.1:'+port,token='fixture-verified-nonce';
 await mkdir(data,{recursive:true});await mkdir(state,{recursive:true});
 await writeFile(join(data,'settings.json'),JSON.stringify({hardwareAcceleration:false,preferredEncoder:'auto',downloadFolder:'',videoQuality:'balanced',audioQuality:'high',autoCleanup:true}));
 const feed=http.createServer((req,res)=>{
  const base='http://127.0.0.1:'+feed.address().port;
  if(req.url==='/manifest.json')return res.end(bytes);
  if(req.url==='/manifest.sig')return res.end(signature);
  return res.end(JSON.stringify({tag_name:'v'+buildVersion,draft:false,prerelease:false,assets:[{name:'manifest.json',browser_download_url:base+'/manifest.json'},{name:'manifest.sig',browser_download_url:base+'/manifest.sig'}]}));
 });
 await new Promise(r=>feed.listen(0,'127.0.0.1',r));
 let child;
 const start=async feedUrl=>{
  let log='';
  child=spawn(process.execPath,['server.mjs'],{windowsHide:true,cwd:resolve('app'),env:{...process.env,CONVERTER_PORT:String(port),CONVERTER_DIST_FEED:feedUrl,CONVERTER_DIST_TEST_FEED:'1',CONVERTER_APP_VERSION:'1.0.0',CONVERTER_RELEASE_MODE:'1',CONVERTER_DATA_DIR:data,CONVERTER_INSTALL_ROOT:root,CONVERTER_LAUNCH_TOKEN:token,CONVERTER_RELEASE_KEY_N:Buffer.from(jwk.n,'base64url').toString('base64'),CONVERTER_RELEASE_KEY_E:Buffer.from(jwk.e,'base64url').toString('base64')},stdio:['ignore','pipe','pipe']});
  child.stderr.on('data',x=>log+=x);
  for(let i=0;i<60;i++){try{const r=await fetch(origin+'/health');if(r.ok){assert.equal(r.headers.get('x-converter-version'),'1.0.0');return;}}catch{}await wait(100);}
  throw Error(log||'server did not start');
 };
 const call=(route,options)=>fetch(origin+'/api/distribution/'+route,options);
 const check=async expected=>{
  assert.equal((await call('status').then(r=>r.json())).update.state,'idle');
  assert.equal((await call('check',{method:'POST',headers:{Origin:origin,'X-Converter':'1'}})).status,202);
  for(let i=0;i<60;i++){
   const u=(await call('status').then(r=>r.json())).update;
   if(u.state===expected)return u;
   await wait(100);
  }
  throw Error('update check did not reach '+expected);
 };
 const stop=async()=>{
  const closed=new Promise(resolve=>child.once('close',resolve));
  assert.equal((await call('shutdown',{method:'POST',headers:{'X-Converter-Launch':token}})).status,200);
  await Promise.race([closed,wait(5000).then(()=>{throw Error('backend did not stop');})]);child=null;
 };
 try{
  await start('http://127.0.0.1:'+feed.address().port+'/latest');
  const quick=await fetch(origin+'/api/settings?hardware=0');
  assert.equal(quick.status,200);
  const preference=(await quick.json());
  assert.equal(preference.settings.hardwareAcceleration,false);
  assert.equal('hardware' in preference,false);
  const markup=await (await fetch(origin+'/')).text();
  assert.ok(markup.includes('/api/settings?hardware=0'));
  const u=await check('available');
  assert.equal(u.state,'available');assert.equal(u.version,buildVersion);assert.equal(u.size,8192);assert.equal(u.notes,m.notes);
  assert.equal((await call('shutdown',{method:'POST'})).status,403);
  const a=await call('history',{method:'POST',headers:{Origin:origin,'X-Converter':'1','X-Filename':'saved-test.png'},body:Buffer.from('persisted result fixture')});
  assert.equal(a.status,201);const img=await a.json();
  const post=name=>call('history',{method:'POST',headers:{Origin:origin,'X-Converter':'1','X-Filename':name},body:Buffer.from('sprites')});
  const pack=await post('sheet.zip');assert.equal(pack.status,201);assert.equal(await(await fetch(origin+(await pack.json()).href)).text(),'sprites');
  assert.equal((await post('tool.exe')).status,400);
  await stop();
  await new Promise(r=>feed.close(r));
  await start('http://127.0.0.1:1/latest');
  const list=await(await call('history')).json();assert.deepEqual(list.records.map(r=>r.name).sort(),['saved-test.png','sheet.zip']);
  assert.equal(await(await fetch(origin+img.href)).text(),'persisted result fixture');
  assert.equal(JSON.parse(await readFile(join(data,'settings.json'),'utf8')).hardwareAcceleration,false);
  await check('offline');
  await stop();
 }finally{if(child)child.kill();if(feed.listening)await new Promise(r=>feed.close(r));await rm(root,{recursive:true,force:true});}
});
