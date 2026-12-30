import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn,execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdtemp,mkdir,readFile,readdir,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
import {createServer} from 'node:net';
import {blankGraph,checkFiles,connectProblem,defaults,normalizeGraph,order,outputName,parseTime,starters,tools,validate} from '../app/workflow-core.mjs';

// Builds a graph from {id:[type,params]} and 'a>b' connections.
const graph=(nodes,...edges)=>({nodes:Object.entries(nodes).map(([id,[type,params]],i)=>({id,type,x:i*250,y:0,params:{...defaults(type),...params}})),edges:edges.map(e=>{const [from,to]=e.split('>');return {from,to};})});
const chain=(...steps)=>graph(Object.fromEntries([['input'],...steps,['output']].map((s,i)=>['n'+i,s])),...Array.from({length:steps.length+1},(_,i)=>'n'+i+'>n'+(i+1)));
const messages=g=>validate(g).map(i=>i.message).join(' | ');

test('every tool has working defaults and every starter is ready to run',()=>{
 for(const [type,t] of Object.entries(tools)){assert.ok(t.label&&t.summary(defaults(type)));if(t.request)assert.ok(t.request(defaults(type),{duration:5}).mode);}
 for(const s of starters)assert.deepEqual(validate(normalizeGraph(s.graph())),[],s.name);
 assert.notEqual(messages(blankGraph()),'');
});
test('connections are checked for type, loops, direction and repeats',()=>{
 const g=graph({a:['input'],b:['extract'],c:['trim'],d:['upscale'],e:['output'],f:['convert',{format:'mp3'}],g:['gif']},'a>b');
 assert.match(connectProblem(g,'b','c'),/needs video, but extract audio gives audio/);
 assert.match(connectProblem(g,'c','d'),/needs image/);
 assert.equal(connectProblem(g,'a','c'),'');assert.equal(connectProblem(g,'c','f'),'');
 assert.match(connectProblem(g,'d','f'),/convert needs video or audio/);
 assert.match(connectProblem(g,'g','d'),/gives gif/);
 assert.match(connectProblem(g,'a','b'),/already/);assert.match(connectProblem(g,'b','b'),/itself/);
 assert.match(connectProblem(g,'e','b'),/end of a chain/);assert.match(connectProblem(g,'b','a'),/start of a chain/);assert.match(connectProblem(g,'a','e'),/add a tool/);
 const loop=graph({a:['input'],b:['trim'],c:['codec'],d:['output']},'a>b','b>c','c>d');
 assert.match(connectProblem(loop,'c','b'),/loop/);
 loop.edges.push({from:'c',to:'b'});assert.equal(order(loop),null);assert.match(messages(loop),/loop/);
});
test('unfinished or invalid workflows explain what to fix',()=>{
 assert.match(messages(graph({a:['input'],b:['trim'],c:['output']},'a>b')),/trim video is not connected to anything after it.*save result has nothing connected/);
 assert.match(messages(chain(['compress',{target:0}])),/target size \(mb\) must be between/);
 assert.match(messages(chain(['compress',{target:''}])),/target size/);
 assert.match(messages(chain(['trim',{start:'5',end:'2'}])),/end time must be after/);
 assert.match(messages(chain(['trim',{start:'soon'}])),/start time must be seconds/);
 assert.match(messages(graph({a:['input'],b:['trim'],c:['trim'],d:['codec'],e:['output']},'a>b','a>c','b>d','c>d','d>e')),/takes one connection/);
 assert.equal(messages(graph({a:['input'],b:['trim'],c:['trim'],d:['merge'],e:['output']},'a>b','a>c','b>d','c>d','d>e')),'');
 for(const bad of [null,{},{nodes:[],edges:'x'},{nodes:[{id:'a',type:'constructor'}],edges:[]},{nodes:[{id:'../x',type:'trim'}],edges:[]},{nodes:[],edges:[{from:'a',to:'b'}]},{nodes:Array.from({length:41},(_,i)=>({id:'n'+i,type:'trim'})),edges:[]}])assert.throws(()=>normalizeGraph(bad));
 const safe=normalizeGraph({nodes:[{id:'a',type:'convert',x:NaN,params:{format:'exe',extra:1}}],edges:[]}).nodes[0];
 assert.deepEqual(safe,{id:'a',type:'convert',x:0,y:0,params:{format:'mp4'}});
});
test('files are checked against the whole chain before running',()=>{
 const files=[{name:'a.mp4',kind:'video'},{name:'b.png',kind:'image'},{name:'c.mp3',kind:'audio'}];
 assert.deepEqual(checkFiles(chain(['extract'],['clean']),files).map(p=>p.file),[1]);
 assert.deepEqual(checkFiles(chain(['trim']),files).map(p=>p.file),[1,2]);
 assert.match(checkFiles(chain(['merge']),files.slice(0,1))[0].message,/at least two/);
});
test('time and file names are handled safely',()=>{
 assert.equal(parseTime('1:02.5'),62.5);assert.ok(Number.isNaN(parseTime('1:75')));assert.ok(Number.isNaN(parseTime('')));
 assert.equal(outputName('{name}-{number}','my.clip.mp4',3,'mp3'),'my.clip-3.mp3');
 assert.equal(outputName('{name}','$& {number}.mp4',1,'gif'),'$& {number}.gif');
 assert.equal(outputName('../../{name}','x.mp4',1,'mp4'),'.._.._x.mp4');assert.equal(outputName('con','x',1,'mp4'),'_con.mp4');
});

let app;
test.before(async()=>{
 const dir=await mkdtemp(join(tmpdir(),'converter-workflow-test-')),downloads=join(dir,'downloads'),media=join(dir,'media'),temp=join(dir,'temp');
 await Promise.all([mkdir(downloads),mkdir(media),mkdir(temp)]);
 await writeFile(join(dir,'settings.json'),JSON.stringify({downloadFolder:downloads,hardwareAcceleration:false}));
 const probe=createServer();probe.listen(0,'127.0.0.1');await once(probe,'listening');const port=probe.address().port;await new Promise(r=>probe.close(r));
 const ff=(...args)=>execFileSync('ffmpeg',['-hide_banner','-v','error','-y',...args]);
 const clip=(name,color,seconds,sound=true)=>ff('-f','lavfi','-i','testsrc2=size=160x90:rate=30','-f','lavfi','-i','sine=frequency='+color,'-t',String(seconds),...(sound?[]:['-map','0:v']),'-c:v','libx264','-preset','ultrafast','-c:a','aac',join(media,name));
 clip('one.mp4',440,3);clip('two.mp4',660,2);clip('silent.mp4',440,2,false);
 ff('-f','lavfi','-i','testsrc2=size=1280x720:rate=60','-t','40','-c:v','libx264','-preset','ultrafast',join(media,'long.mp4'));
 ff('-f','lavfi','-i','testsrc2=size=64x64','-frames:v','1',join(media,'photo.png'));
 let child;
 const origin='http://127.0.0.1:'+port;
 const start=async()=>{child=spawn(process.execPath,['app/server.mjs'],{env:{...process.env,CONVERTER_QA_PORT:String(port),CONVERTER_DATA_DIR:dir,TEMP:temp,TMP:temp,TMPDIR:temp},windowsHide:true,stdio:['ignore','pipe','inherit']});await once(child.stdout,'data');};
 const stop=async()=>{const exit=once(child,'exit');child.kill();await exit;};
 await start();
 const call=async(path,method='GET',body,headers={})=>{const r=await fetch(origin+path,{method,headers:{...(method==='GET'?{}:{origin,'x-converter':'1'}),...headers},body:body===undefined?undefined:JSON.stringify(body)});return {status:r.status,...await r.json()};};
 const upload=async name=>{const r=await fetch(origin+'/api/jobs',{method:'POST',headers:{origin,'x-converter':'1','x-filename':encodeURIComponent(name)},body:await readFile(join(media,name))});assert.equal(r.status,201);return (await r.json()).id;};
 const begin=async(g,names)=>call('/api/workflow-runs','POST',{graph:g,files:await Promise.all(names.map(upload))});
 const finish=async(id,watch=()=>{})=>{for(let i=0;i<900;i++){const r=await call('/api/workflow-runs/'+id);watch(r);if(r.state!=='running')return r;await new Promise(x=>setTimeout(x,60));}throw Error('workflow timed out');};
 const run=async(g,names,watch)=>{const r=await begin(g,names);assert.equal(r.status,202,r.error);return finish(r.id,watch);};
 const result=async r=>{const path=join(dir,r.id+'.'+r.outputName.split('.').pop());await writeFile(path,Buffer.from(await(await fetch(origin+'/api/jobs/'+r.id+'/file')).arrayBuffer()));return JSON.parse(execFileSync('ffprobe',['-v','error','-show_streams','-show_format','-of','json',path],{encoding:'utf8'}));};
 // Step folders hold the unfinished work of a run. None may stay behind.
 const leftovers=async()=>{const box=(await readdir(temp)).filter(x=>x.startsWith('converter-toolbox-'));return (await Promise.all(box.map(x=>readdir(join(temp,x))))).flat().filter(x=>x.startsWith('step-'));};
 const hash=async p=>createHash('sha256').update(await readFile(p)).digest('hex');
 app={dir,downloads,media,origin,call,upload,begin,finish,run,result,leftovers,hash,stop,start};
});
test.after(async()=>{await app.stop();await rm(app.dir,{recursive:true,force:true,maxRetries:5,retryDelay:200});});

test('one file goes through a chain with live progress and the original is untouched',async()=>{
 const original=join(app.media,'one.mp4'),before=await app.hash(original),seen=new Set();
 const done=await app.run(chain(['trim',{start:'0.5',end:'2'}],['extract',{format:'wav',channels:'1'}],['clean',{operation:'noise',format:'mp3'}]),['one.mp4'],r=>{for(const [id,n] of Object.entries(r.nodes))seen.add(id+n.state);assert.ok(r.progress>=0&&r.progress<=100);});
 assert.equal(done.state,'done',JSON.stringify(done.errors));assert.equal(done.progress,100);
 assert.ok(Object.values(done.nodes).every(n=>n.state==='done'&&n.progress===100));assert.ok([...seen].some(x=>x.endsWith('running')));
 assert.equal(done.results.length,1);assert.equal(done.results[0].outputName,'one-output.mp3');
 const info=await app.result(done.results[0]);assert.equal(info.streams[0].codec_name,'mp3');assert.equal(info.streams[0].channels,1);assert.ok(Math.abs(info.format.duration-1.5)<.12);
 // Only the final file is saved, never the steps in between.
 assert.deepEqual(await readdir(app.downloads),['one-output.mp3']);
 assert.equal(await app.hash(original),before);assert.deepEqual(await app.leftovers(),[]);
});
test('a batch keeps going when one file fails and names the reason',async()=>{
 const done=await app.run(chain(['trim',{end:'1'}],['extract',{format:'flac'}]),['one.mp4','silent.mp4','photo.png','two.mp4']);
 assert.equal(done.state,'partial');assert.deepEqual(done.results.map(r=>r.outputName),['one-output.flac','two-output.flac']);
 assert.deepEqual(done.errors.map(e=>[e.tool,e.file]),[['trim video','photo.png'],['extract audio','silent.mp4']]);
 assert.match(done.errors[0].message,/this is an image file\. trim video needs video/);assert.match(done.errors[1].message,/no audio track/);
 assert.equal(done.nodes.n1.state,'partial');assert.equal(done.nodes.n1.failed,1);assert.equal(done.nodes.n1.total,4);assert.equal(done.nodes.n3.state,'done');
 assert.deepEqual(await app.leftovers(),[]);
});
test('branches give several results and merge joins a batch in file order',async()=>{
 const g=graph({a:['input'],b:['merge',{method:'encode'}],c:['codec',{codec:'vp9'}],d:['output',{name:'joined'}],e:['gif',{end:'1',fps:5,resolution:'source'}],f:['output',{name:'{name}-{number}'}],r:['inspect'],s:['output']},'a>b','b>c','c>d','b>e','e>f','b>r','r>s');
 const done=await app.run(g,['two.mp4','one.mp4']);
 assert.equal(done.state,'done',JSON.stringify(done.errors));
 const by=Object.fromEntries(done.results.map(r=>[r.outputName,r]));assert.deepEqual(Object.keys(by).sort(),['joined.webm','two-1.gif','two-output.txt']);
 const video=await app.result(by['joined.webm']);assert.equal(video.streams[0].codec_name,'vp9');assert.ok(Math.abs(video.format.duration-5)<.2);
 assert.equal((await app.result(by['two-1.gif'])).streams[0].codec_name,'gif');
 const zip=await fetch(app.origin+'/api/zip',{method:'POST',headers:{origin:app.origin,'x-converter':'1'},body:JSON.stringify({ids:done.results.map(r=>r.id)})});assert.equal(zip.status,200);assert.ok((await zip.arrayBuffer()).byteLength>1000);
 const missing=await app.run(chain(['trim',{start:'2.5'}],['merge']),['one.mp4','two.mp4','one.mp4']);
 assert.equal(missing.state,'error');assert.match(missing.errors.at(-1).message,/merge stopped because two\.mp4/);assert.equal(missing.nodes.n3.state,'skipped');
 assert.deepEqual(await app.leftovers(),[]);
});
test('images can be converted in a batch, and every compress and convert step runs',async()=>{
 const images=await app.run(chain(['convert',{format:'webp'}],['convert',{format:'jpg'}]),['photo.png','photo.png']);
 assert.equal(images.state,'done',JSON.stringify(images.errors));assert.equal(images.results.length,2);
 const video=await app.run(chain(['compress',{target:1,resolution:'240'}],['convert',{format:'mkv'}],['trim',{method:'lossless'}]),['one.mp4']);
 assert.equal(video.state,'done',JSON.stringify(video.errors));assert.match((await app.result(video.results[0])).format.format_name,/matroska/);
});
test('cancelling stops the work, reports it and allows a new run',async()=>{
 const started=await app.begin(chain(['codec',{codec:'hevc'}],['codec',{codec:'vp9'}]),['long.mp4']);
 assert.equal(started.status,202);
 let busy;for(let i=0;i<100;i++){busy=await app.call('/api/workflow-runs/'+started.id);if(busy.nodes.n1.progress>0)break;await new Promise(r=>setTimeout(r,50));}
 assert.equal(busy.nodes.n1.state,'running');assert.equal((await app.call('/api/workflow-runs')).run.id,started.id);
 const second=await app.begin(chain(['trim']),['one.mp4']);assert.equal(second.status,409);assert.match(second.error,/already running/);
 const at=Date.now();await app.call('/api/workflow-runs/'+started.id+'/cancel','POST',{});
 const done=await app.finish(started.id);assert.ok(Date.now()-at<5000);
 assert.equal(done.state,'cancelled');assert.equal(done.results.length,0);assert.deepEqual(done.errors,[]);assert.equal(done.nodes.n1.state,'cancelled');assert.equal(done.nodes.n3.state,'cancelled');
 assert.deepEqual(await app.leftovers(),[]);assert.equal((await app.call('/api/workflow-runs')).run,null);
 assert.equal((await app.run(chain(['trim',{end:'1'}]),['one.mp4'])).state,'done');
});
test('invalid runs and outside requests are refused',async()=>{
 const id=await app.upload('one.mp4'),post=(graph,files)=>app.call('/api/workflow-runs','POST',{graph,files});
 assert.equal((await post(blankGraph(),[id])).status,400);assert.match((await post(chain(['extract'],['trim']),[id])).error,/trim video needs video/);
 assert.match((await post(chain(['trim']),[])).error,/at least one file/);assert.match((await post(chain(['trim']),['nope'])).error,/no longer available/);
 assert.match((await post(chain(['trim']),[id,id])).error,/twice/);assert.match((await post(chain(['merge']),[id])).error,/at least two/);
 assert.equal((await app.call('/api/workflow-runs/unknown')).status,404);
 for(const headers of [{origin:'https://example.test'},{'x-converter':'0'}])assert.equal((await app.call('/api/workflows','POST',{name:'x',graph:blankGraph()},headers)).status,403);
});
test('workflows save, load, rename and delete, and survive a restart',async()=>{
 const g=chain(['trim',{end:'4'}],['gif']),made=await app.call('/api/workflows','POST',{name:'  My clip  ',graph:g});
 assert.equal(made.status,201);assert.equal(made.name,'My clip');assert.deepEqual(made.graph,normalizeGraph(g));
 assert.equal((await app.call('/api/workflows','POST',{name:'my CLIP',graph:g})).status,409);assert.equal((await app.call('/api/workflows','POST',{name:' ',graph:g})).status,400);assert.equal((await app.call('/api/workflows','POST',{name:'bad',graph:{}})).status,400);
 // An unfinished workflow can still be saved as a draft.
 const drafts=await Promise.all(['b','c','d'].map(name=>app.call('/api/workflows','POST',{name,graph:blankGraph()})));assert.ok(drafts.every(d=>d.status===201));
 assert.equal((await app.call('/api/workflows/'+made.id,'POST',{name:'Holiday'})).name,'Holiday');
 assert.equal((await app.call('/api/workflows/'+made.id,'POST',{graph:blankGraph()})).graph.nodes.length,2);
 await app.stop();await app.start();
 assert.deepEqual((await app.call('/api/workflows')).workflows.map(w=>w.name),['b','c','d','Holiday']);
 assert.equal((await app.call('/api/workflows/'+made.id,'DELETE')).status,200);assert.equal((await app.call('/api/workflows/'+made.id,'DELETE')).status,404);assert.equal((await app.call('/api/workflows')).workflows.length,3);
 await writeFile(join(app.dir,'workflows.json'),'{broken');assert.deepEqual((await app.call('/api/workflows')).workflows,[]);assert.ok((await readdir(app.dir)).some(x=>x.startsWith('workflows.json.unreadable-')));
});
