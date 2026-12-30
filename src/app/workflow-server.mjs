import {mkdir,readFile,rename,rm,writeFile} from 'node:fs/promises';
import {dirname,extname,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {MAX_FILES,checkFiles,fileProblem,normalizeGraph,order,outputName,requestFor,tools,validate} from './workflow-core.mjs';
import {addResult,runStep,uploadedJob} from './toolbox.mjs';

const file=process.env.CONVERTER_DATA_DIR?join(process.env.CONVERTER_DATA_DIR,'workflows.json'):fileURLToPath(new URL('./data/workflows.json',import.meta.url));
const MAX_SAVED=200;
const phone=process.argv.includes('--phone');
const json=(res,code,data)=>{res.writeHead(code,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify(data));};
const fail=(status,message,extra)=>Object.assign(new Error(message),{status,extra});

// Saved workflows live in one file. Reads and writes take turns so none is lost.
let queue=Promise.resolve();
const turn=work=>{const next=queue.then(work,work);queue=next.catch(()=>{});return next;};
async function load(){
 let raw;
 try{raw=await readFile(file,'utf8');}catch(e){if(e.code==='ENOENT')return [];throw fail(500,'saved workflows could not be read');}
 try{const saved=JSON.parse(raw).workflows;if(!Array.isArray(saved))throw Error();return saved;}
 catch{
  // Keep the unreadable file for recovery instead of overwriting it.
  await rename(file,file+'.unreadable-'+Date.now());
  return [];
 }
}
async function store(workflows){
 await mkdir(dirname(file),{recursive:true});
 const temp=file+'.'+crypto.randomUUID()+'.tmp';
 try{await writeFile(temp,JSON.stringify({version:1,workflows},null,1),'utf8');await rename(temp,file);}
 catch(e){await rm(temp,{force:true});throw fail(500,'the workflow could not be saved: '+(e.code||e.message));}
}
function cleanTitle(value){
 const name=typeof value==='string'?value.replace(/[\u0000-\u001f]/g,' ').trim():'';
 if(!name)throw fail(400,'enter a workflow name');
 if(name.length>80)throw fail(400,'use a workflow name of up to 80 characters');
 return name;
}
function unique(workflows,name,id){
 if(workflows.some(w=>w.id!==id&&w.name.toLowerCase()===name.toLowerCase()))throw fail(409,'a workflow named "'+name+'" already exists');
}
const parseGraph=raw=>{try{return normalizeGraph(raw);}catch(e){throw fail(400,e.message);}};
const create=body=>turn(async()=>{
 const workflows=await load(),name=cleanTitle(body.name),graph=parseGraph(body.graph);
 if(workflows.length>=MAX_SAVED)throw fail(409,'you have '+MAX_SAVED+' saved workflows. delete one first');
 unique(workflows,name);
 const item={id:crypto.randomUUID(),name,updated:Date.now(),graph};
 await store([...workflows,item]);return item;
});
const update=(id,body)=>turn(async()=>{
 const workflows=await load(),item=workflows.find(w=>w.id===id);
 if(!item)throw fail(404,'this workflow no longer exists');
 if(body.name!==undefined){const name=cleanTitle(body.name);unique(workflows,name,id);item.name=name;}
 if(body.graph!==undefined)item.graph=parseGraph(body.graph);
 item.updated=Date.now();await store(workflows);return item;
});
const remove=id=>turn(async()=>{
 const workflows=await load();
 if(!workflows.some(w=>w.id===id))throw fail(404,'this workflow no longer exists');
 await store(workflows.filter(w=>w.id!==id));
});

const runs=new Map();
let active=null;
export const workflowBusy=()=>!!active;
const settled=new Set(['done','partial','error','skipped','cancelled']);
function snapshot(run){
 const nodes=Object.fromEntries([...run.nodes].map(([id,n])=>{
  const live=n.job;
  const part=live?.progress??0;
  const progress=settled.has(n.state)?100:n.total?Math.min(99,Math.floor((n.finished*100+part)/n.total)):0;
  return [id,{state:n.state,progress,total:n.total,finished:n.finished,failed:n.failed,file:n.file,error:n.error,
   stage:live?.stage||n.stage||'',waiting:!!live&&live.progress===null,encoder:live?.encoder||n.encoder||''}];
 }));
 const values=Object.values(nodes);
 return {id:run.id,name:run.name,state:run.state,progress:Math.floor(values.reduce((sum,n)=>sum+n.progress,0)/values.length),
  cancelling:run.state==='running'&&run.controller.signal.aborted,nodes,files:run.files,results:run.results,errors:run.errors};
}

async function execute(run,graph,sources){
 const {signal}=run.controller;
 const by=new Map(graph.nodes.map(n=>[n.id,n])),items=new Map();
 // A temporary file is removed as soon as the last node that needs it has finished.
 const release=async item=>{if(item.dir&&--item.uses<=0)await rm(item.dir,{recursive:true,force:true,maxRetries:5,retryDelay:200}).catch(()=>{});};
 const report=(node,item,message)=>{
  const state=run.nodes.get(node.id);state.failed++;state.error=message;
  run.errors.push({node:node.id,tool:tools[node.type].label,file:item?.origin??'',message});
 };
 for(const id of order(graph)){
  const node=by.get(id),tool=tools[node.type],state=run.nodes.get(id);
  const uses=graph.edges.filter(e=>e.from===id).length;
  const incoming=node.type==='input'
   ?sources.map((job,index)=>({path:job.input,name:job.name,type:job.kind,origin:job.name,index}))
   :graph.edges.filter(e=>e.to===id).flatMap(e=>items.get(e.from));
  if(tool.many)incoming.sort((a,b)=>a.index-b.index);
  const usable=incoming.filter(x=>!x.failed),produced=incoming.filter(x=>x.failed);
  items.set(id,produced);
  if(!usable.length){state.state='skipped';state.stage='nothing reached this node';continue;}
  state.state='running';
  const batches=tool.many?[usable]:usable.map(x=>[x]);
  state.total=batches.length;
  for(const batch of batches){
   signal.throwIfAborted();
   const [item]=batch;
   state.file=batch.length>1?batch.length+' clips':item.origin;state.job=null;
   try{
    for(const x of batch){const problem=fileProblem(node,x.type);if(problem)throw new Error(batch.length>1?x.origin+': '+problem:problem);}
    // Joining what is left would silently drop a clip from the finished video.
    if(tool.many&&produced.length)throw new Error('merge stopped because '+produced.map(x=>x.origin).join(', ')+' could not be processed');
    if(tool.many&&batch.length<2)throw new Error('merge videos needs at least two clips');
    if(node.type==='input')produced.push({...item,uses});
    else if(node.type==='output'){
     state.stage='saving';
     run.results.push(await addResult(item.path,outputName(node.params.name,item.origin,item.index+1,extname(item.path).slice(1))));
    }else{
     const done=await runStep({name:item.name,input:item.path,sources:tool.many?batch:null,signal,
      prepare:media=>requestFor(node,media),onStart:job=>{state.job=job;}});
     state.encoder=done.encoder;state.note=done.fallbackReason;
     produced.push({path:done.output,name:done.outputName,dir:done.dir,type:tool.out(node.params)[0],origin:item.origin,index:item.index,uses});
    }
   }catch(e){
    if(signal.aborted)throw e;
    report(node,batch.length>1?null:item,e.message||'this step failed');
    produced.push({failed:true,origin:item.origin,index:item.index});
   }finally{
    state.job=null;
    if(node.type!=='input')for(const x of batch)await release(x);
   }
   state.finished++;
  }
  state.file='';state.stage='';
  state.state=!state.failed?'done':state.failed<state.total?'partial':'error';
 }
}
async function start(body){
 if(active)throw fail(409,'a workflow is already running. wait for it to finish or cancel it');
 const graph=parseGraph(body.graph),issues=validate(graph);
 if(issues.length)throw fail(400,issues[0].message,{issues});
 const ids=body.files;
 if(!Array.isArray(ids)||!ids.length)throw fail(400,'add at least one file');
 if(ids.length>MAX_FILES)throw fail(400,'run up to '+MAX_FILES+' files at a time');
 if(new Set(ids).size!==ids.length)throw fail(400,'a file was added twice');
 const sources=ids.map(id=>{const job=uploadedJob(id);if(!job)throw fail(400,'a file is no longer available. add it again');return job;});
 const blocked=checkFiles(graph,sources).find(p=>p.file===undefined);
 if(blocked)throw fail(400,blocked.message,{issues:[blocked]});
 const run={id:crypto.randomUUID(),name:typeof body.name==='string'?body.name.slice(0,80):'',state:'running',graph,controller:new AbortController(),
  files:sources.map(j=>j.name),results:[],errors:[],nodes:new Map(graph.nodes.map(n=>[n.id,{state:'waiting',total:0,finished:0,failed:0,file:'',error:'',job:null}]))};
 active=run;runs.set(run.id,run);
 for(const id of runs.keys()){if(runs.size<=20)break;runs.delete(id);}
 // Keep the uploads from being cleaned up while the workflow uses them.
 const keep=setInterval(()=>{for(const job of sources)job.touched=Date.now();},60000);keep.unref();
 execute(run,graph,sources).then(()=>{
  run.state=!run.errors.length?'done':run.results.length?'partial':'error';
 },e=>{
  const cancelled=run.controller.signal.aborted;
  run.state=cancelled?'cancelled':'error';
  if(!cancelled)run.errors.push({node:'',tool:'',file:'',message:e.message||'the workflow stopped unexpectedly'});
  for(const n of run.nodes.values()){n.job=null;if(!settled.has(n.state)){n.state='cancelled';n.stage='';}}
 }).finally(async()=>{clearInterval(keep);active=null;});
 return run;
}

async function readBody(req){
 const chunks=[];let size=0;
 for await(const chunk of req){size+=chunk.length;if(size>262144)throw fail(413,'this workflow is too large');chunks.push(chunk);}
 try{const body=JSON.parse(Buffer.concat(chunks).toString('utf8'));if(body&&typeof body==='object')return body;}catch{}
 throw fail(400,'invalid request');
}
export async function workflows(req,res,origin){
 const {pathname}=new URL(req.url,origin),[,area,id,action,...rest]=pathname.split('/').filter(Boolean);
 if(!/^\/api\/workflow(s|-runs)(\/|$)/.test(pathname))return false;
 try{
  if(phone)throw fail(403,'workflows are available in the app on this pc');
  if(req.method!=='GET'&&(req.headers.origin!==origin||req.headers['x-converter']!=='1'))throw fail(403,'invalid request');
  if(rest.length)throw fail(404,'page not found');
  const route=req.method+' '+area+(id?'/:id':'')+(action?'/'+action:'');
  if(route==='GET workflows')json(res,200,{workflows:(await turn(load)).sort((a,b)=>a.name.localeCompare(b.name))});
  else if(route==='POST workflows')json(res,201,await create(await readBody(req)));
  else if(route==='POST workflows/:id')json(res,200,await update(id,await readBody(req)));
  else if(route==='DELETE workflows/:id'){await remove(id);json(res,200,{deleted:id});}
  else if(route==='GET workflow-runs')json(res,200,{run:active?{...snapshot(active),graph:active.graph}:null});
  else if(route==='POST workflow-runs')json(res,202,snapshot(await start(await readBody(req))));
  else{
   const run=area==='workflow-runs'&&runs.get(id);
   if(!run)throw fail(404,'this workflow run no longer exists');
   if(route==='POST workflow-runs/:id/cancel'){if(run.state==='running')run.controller.abort();json(res,200,snapshot(run));}
   else if(route==='GET workflow-runs/:id')json(res,200,snapshot(run));
   else throw fail(404,'page not found');
  }
 }catch(e){if(!res.headersSent&&!res.destroyed)json(res,e.status||500,{error:e.status?e.message:'the workflow request failed',...e.extra});}
 return true;
}
