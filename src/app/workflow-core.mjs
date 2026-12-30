// Shared by the browser editor and the local server, so both apply the same rules.
export const MAX_NODES=40;
export const MAX_FILES=100;
const MAX_EDGES=120;
export const mediaFormats={
 video:['mp4','mov','webm','avi','mkv'],
 audio:['mp3','wav','flac','aac','ogg','m4a'],
 image:['png','jpg','webp','bmp','tiff','ico']
};
export const typeNames={video:'video',audio:'audio',image:'image',gif:'gif',report:'report'};
const allMedia=['video','audio','image'];
const heights=[['source','same as source'],...[240,360,480,720,1080,1440,2160].map(n=>[String(n),n+'p'])];
const lossless=p=>['wav','flac'].includes(p.format);
const kindOfFormat=f=>Object.keys(mediaFormats).find(kind=>mediaFormats[kind].includes(f));

// Each tool describes its settings and how they map to the existing job settings.
export const tools={
 input:{label:'input files',group:'flow',icon:'input',accepts:[],hint:'every file you add starts here.',
  fields:[{key:'kind',label:'file type',type:'select',options:[['any','any media'],['video','video'],['audio','audio'],['image','image']],def:'any'}],
  out:p=>p.kind==='any'?allMedia:[p.kind],
  summary:p=>p.kind==='any'?'any media':p.kind+' only'},
 convert:{label:'convert',group:'convert',icon:'convert',accepts:allMedia,hint:'quality follows your app settings.',
  fields:[{key:'format',label:'output format',type:'select',groups:mediaFormats,def:'mp4'}],
  // The converter can take sound out of a video, but cannot make a picture into a video.
  acceptsFor:p=>({video:['video'],audio:['video','audio'],image:['image']})[kindOfFormat(p.format)],
  out:p=>[kindOfFormat(p.format)],
  summary:p=>'to '+p.format,
  request:p=>({mode:'convert',format:p.format})},
 codec:{label:'change codec',group:'convert',icon:'codec',accepts:['video'],hint:'choose h.264 if a video will not play.',
  fields:[{key:'codec',label:'output codec',type:'select',options:[['h264','h.264 / avc (mp4)'],['hevc','h.265 / hevc (mp4)'],['vp9','vp9 (webm)']],def:'h264'}],
  out:()=>['video'],summary:p=>({h264:'h.264',hevc:'h.265',vp9:'vp9'})[p.codec],
  request:p=>({mode:'codec',codec:p.codec})},
 compress:{label:'compress video',group:'convert',icon:'compress',accepts:['video'],
  fields:[{key:'target',label:'target size (mb)',type:'number',min:.1,max:2048,step:.1,def:20},
   {key:'resolution',label:'maximum height',type:'select',options:heights,def:'source'},
   {key:'quality',label:'compression quality',type:'select',options:[['medium','balanced'],['slow','higher quality · slower'],['fast','faster']],def:'medium'}],
  out:()=>['video'],summary:p=>'to '+p.target+' mb'+(p.resolution==='source'?'':' · '+p.resolution+'p'),
  request:p=>({mode:'compress',target:p.target,resolution:p.resolution,quality:p.quality})},
 trim:{label:'trim video',group:'edit',icon:'trim',accepts:['video'],hint:'files shorter than the end time stop at their own end.',
  fields:[{key:'start',label:'start time',type:'time',def:'0',placeholder:'0'},
   {key:'end',label:'end time',type:'time',def:'',placeholder:'end of video',optional:true},
   {key:'method',label:'cut precision',type:'select',options:[['accurate','frame-accurate'],['lossless','lossless (keyframe cut)']],def:'accurate'}],
  out:()=>['video'],summary:p=>(p.start||'0')+' → '+(p.end||'end'),
  request:(p,m)=>({mode:'trim',...range(p,m.duration),method:p.method})},
 merge:{label:'merge videos',group:'edit',icon:'merge',accepts:['video'],many:true,hint:'joins every clip that arrives, in file order, into one video.',
  fields:[{key:'format',label:'output format',type:'select',options:['mp4','mkv','mov','webm'].map(x=>[x,x]),def:'mp4'},
   {key:'resolution',label:'resolution',type:'select',options:[['source','match first clip'],...heights.slice(2)],def:'source'},
   {key:'fps',label:'frame rate',type:'select',options:[['source','match first clip'],...['24','25','30','50','60'].map(x=>[x,x+' fps'])],def:'source'},
   {key:'quality',label:'quality',type:'select',options:['high','balanced','small'].map(x=>[x,x]),def:'balanced'},
   {key:'method',label:'merge mode',type:'select',options:[['auto','lossless when compatible'],['encode','always re-encode']],def:'auto'}],
  out:()=>['video'],summary:p=>'into one '+p.format,
  request:p=>({mode:'merge',format:p.format,resolution:p.resolution,fps:p.fps,quality:p.quality,method:p.method})},
 extract:{label:'extract audio',group:'audio',icon:'extract',accepts:['video','audio'],
  fields:[{key:'format',label:'output format',type:'select',options:mediaFormats.audio.map(x=>[x,x]),def:'mp3'},
   {key:'bitrate',label:'bitrate (kbps)',type:'number',min:32,max:320,step:1,def:320,show:p=>!lossless(p)},
   {key:'sampleRate',label:'sample rate',type:'select',options:[['source','same as source'],['22050','22.05 khz'],['44100','44.1 khz'],['48000','48 khz'],['96000','96 khz']],def:'source'},
   {key:'channels',label:'channels',type:'select',options:[['source','same as source'],['1','mono'],['2','stereo']],def:'source'}],
  out:()=>['audio'],summary:p=>p.format+(lossless(p)?' · lossless':' · '+p.bitrate+' kbps'),
  request:p=>({mode:'extract',format:p.format,bitrate:p.bitrate,sampleRate:p.sampleRate,channels:p.channels})},
 clean:{label:'clean audio',group:'audio',icon:'clean',accepts:['video','audio'],hint:'the result is an audio file. vocal separation uses the local ai model.',
  fields:[{key:'operation',label:'cleanup mode',type:'select',options:[['noise','remove background noise'],['vocals','isolate vocals'],['instrumental','extract instrumental']],def:'noise'},
   {key:'strength',label:'noise reduction',type:'range',min:0,max:100,step:1,def:55,unit:'%',show:p=>p.operation==='noise'},
   {key:'format',label:'output format',type:'select',options:['mp3','wav','flac'].map(x=>[x,x]),def:'wav'}],
  out:()=>['audio'],summary:p=>({noise:'noise · '+p.strength+'%',vocals:'vocals',instrumental:'instrumental'})[p.operation]+' · '+p.format,
  request:p=>({mode:'clean',operation:p.operation,strength:p.strength,format:p.format})},
 upscale:{label:'upscale image',group:'image',icon:'upscale',accepts:['image'],hint:'uses the local ai model. results can be up to 32 megapixels.',
  fields:[{key:'scale',label:'upscale factor',type:'select',options:[['2','2×'],['4','4×']],def:'2'},
   {key:'format',label:'output format',type:'select',options:['png','jpg','webp'].map(x=>[x,x]),def:'png'},
   {key:'quality',label:'image quality',type:'range',min:1,max:100,step:1,def:90,unit:'%',show:p=>p.format!=='png'}],
  out:()=>['image'],summary:p=>p.scale+'× · '+p.format,
  request:p=>({mode:'upscale',scale:p.scale,format:p.format,quality:p.quality})},
 gif:{label:'make gif',group:'image',icon:'gif',accepts:['video'],
  fields:[{key:'start',label:'start time',type:'time',def:'0',placeholder:'0'},
   {key:'end',label:'end time',type:'time',def:'',placeholder:'end of video',optional:true},
   {key:'fps',label:'frames per second',type:'range',min:1,max:30,step:1,def:12,unit:' fps'},
   {key:'resolution',label:'maximum height',type:'select',options:heights,def:'480'},
   {key:'loop',label:'looping',type:'select',options:[['forever','loop forever'],['once','play once']],def:'forever'}],
  out:()=>['gif'],summary:p=>p.fps+' fps'+(p.resolution==='source'?'':' · '+p.resolution+'p'),
  request:(p,m)=>({mode:'gif',...range(p,m.duration),fps:p.fps,resolution:p.resolution,loop:p.loop})},
 inspect:{label:'media report',group:'flow',icon:'inspect',accepts:[...allMedia,'gif'],hint:'writes the file details to a text report.',
  fields:[],out:()=>['report'],summary:()=>'text report',request:()=>({mode:'inspect'})},
 output:{label:'save result',group:'flow',icon:'output',accepts:[...allMedia,'gif','report'],hint:'use {name} for the source name and {number} for its place in the list. your originals are never changed.',
  fields:[{key:'name',label:'file name',type:'text',max:100,def:'{name}-output',placeholder:'{name}-output'}],
  out:()=>[],summary:p=>p.name}
};
export const groups=[['convert','convert'],['edit','edit'],['audio','audio'],['image','image'],['flow','flow']];

export function parseTime(raw){
 const parts=String(raw??'').trim().split(':');
 if(parts.length>3||parts.some((p,i)=>!(i===parts.length-1?/^(?:\d+(?:\.\d{1,3})?|\.\d{1,3})$/:/^\d+$/).test(p)))return NaN;
 if(parts.length>1&&(Number(parts.at(-1))>=60||(parts.length===3&&Number(parts[1])>=60)))return NaN;
 return parts.reduce((total,x)=>total*60+Number(x),0);
}
function range(p,duration){
 const start=parseTime(p.start||'0'),end=p.end?Math.min(parseTime(p.end),duration):duration;
 if(!(duration>0))throw new Error('this video has no known duration');
 if(start>=duration)throw new Error('the start time is after the end of this '+duration.toFixed(1)+' s video');
 return {start,end};
}
export const defaults=type=>Object.fromEntries(tools[type].fields.map(f=>[f.key,f.def]));
const choices=f=>f.groups?Object.values(f.groups).flat():f.options.map(o=>o[0]);
function cleanValue(f,value){
 if(value==null)return f.def;
 if(f.type==='select')return choices(f).includes(String(value))?String(value):f.def;
 if(f.type==='number'||f.type==='range'){
  // Keep an emptied or out-of-range box as typed. The checker explains it instead of changing it.
  return value===''||!Number.isFinite(Number(value))?'':Number(value);
 }
 return String(value).replace(/[\u0000-\u001f]/g,'').slice(0,f.max??40);
}
export const accepted=node=>{const t=tools[node.type];return t.acceptsFor?t.acceptsFor(node.params):t.accepts;};

// Returns a safe copy. Throws only when the data is not a workflow at all.
export function normalizeGraph(raw){
 if(!raw||!Array.isArray(raw.nodes)||!Array.isArray(raw.edges))throw new Error('this is not a valid workflow');
 if(raw.nodes.length>MAX_NODES)throw new Error('a workflow can have up to '+MAX_NODES+' nodes');
 if(raw.edges.length>MAX_EDGES)throw new Error('this workflow has too many connections');
 const ids=new Set();
 const nodes=raw.nodes.map(n=>{
  if(!n||!Object.hasOwn(tools,n.type))throw new Error('this workflow uses an unknown tool');
  if(typeof n.id!=='string'||!/^[\w-]{1,40}$/.test(n.id)||ids.has(n.id))throw new Error('this workflow has an invalid node');
  ids.add(n.id);
  const place=v=>Number.isFinite(v)?Math.round(Math.min(20000,Math.max(-20000,v))):0;
  const params=n.params&&typeof n.params==='object'?n.params:{};
  return {id:n.id,type:n.type,x:place(n.x),y:place(n.y),params:Object.fromEntries(tools[n.type].fields.map(f=>[f.key,cleanValue(f,Object.hasOwn(params,f.key)?params[f.key]:null)]))};
 });
 const seen=new Set();
 const edges=[];
 for(const e of raw.edges){
  if(!e||!ids.has(e.from)||!ids.has(e.to))throw new Error('this workflow has a broken connection');
  const key=e.from+'>'+e.to;if(seen.has(key))continue;
  seen.add(key);edges.push({from:e.from,to:e.to});
 }
 return {nodes,edges};
}
export function reaches(edges,from,target){
 const stack=[from],seen=new Set();
 while(stack.length){const id=stack.pop();if(id===target)return true;if(seen.has(id))continue;seen.add(id);for(const e of edges)if(e.from===id)stack.push(e.to);}
 return false;
}
// Node ids in running order, or null when the connections form a loop.
export function order(graph){
 const waiting=new Map(graph.nodes.map(n=>[n.id,graph.edges.filter(e=>e.to===n.id).length]));
 const ready=graph.nodes.filter(n=>!waiting.get(n.id)).map(n=>n.id),result=[];
 while(ready.length){
  const id=ready.shift();result.push(id);
  const next=[];
  for(const e of graph.edges)if(e.from===id){waiting.set(e.to,waiting.get(e.to)-1);if(!waiting.get(e.to))next.push(e.to);}
  ready.unshift(...next);
 }
 return result.length===graph.nodes.length?result:null;
}
const list=types=>types.map(t=>typeNames[t]).join(' or ');
export function mismatch(fromNode,toNode){
 const out=tools[fromNode.type].out(fromNode.params),want=accepted(toNode);
 return out.some(t=>want.includes(t))?'':tools[toNode.type].label+' needs '+list(want)+', but '+tools[fromNode.type].label+' gives '+list(out);
}
// Empty text means the connection is allowed.
export function connectProblem(graph,from,to){
 const a=graph.nodes.find(n=>n.id===from),b=graph.nodes.find(n=>n.id===to);
 if(!a||!b)return 'that node no longer exists';
 if(from===to)return 'a node cannot connect to itself';
 if(a.type==='output')return 'save result is the end of a chain';
 if(b.type==='input')return 'input files is the start of a chain';
 if(graph.edges.some(e=>e.from===from&&e.to===to))return 'these nodes are already connected';
 if(a.type==='input'&&b.type==='output')return 'add a tool between the input and the result';
 if(reaches(graph.edges,to,from))return 'that would make a loop';
 return mismatch(a,b);
}
function fieldProblem(node,f){
 if(f.show&&!f.show(node.params))return '';
 const v=node.params[f.key];
 if(f.type==='number'||f.type==='range')return v===''||v<f.min||v>f.max?f.label+' must be between '+f.min+' and '+f.max:'';
 if(f.type==='time')return v===''?(f.optional?'':'enter a '+f.label):Number.isNaN(parseTime(v))?f.label+' must be seconds or hh:mm:ss':'';
 if(f.type==='text')return v.trim()?'':'enter a '+f.label;
 return '';
}
export function validate(graph){
 const issues=[],add=(message,node,edge)=>issues.push({message,...(node?{node}:{}),...(edge?{edge}:{})});
 const by=new Map(graph.nodes.map(n=>[n.id,n]));
 const inputs=graph.nodes.filter(n=>n.type==='input'),outputs=graph.nodes.filter(n=>n.type==='output');
 if(!inputs.length)add('add an input files node');
 for(const extra of inputs.slice(1))add('use one input files node. connect it to several tools instead',extra.id);
 if(!outputs.length)add('add a save result node');
 if(!graph.nodes.some(n=>!['input','output'].includes(n.type)))add('add at least one tool between the input and the result');
 for(const n of graph.nodes){
  const t=tools[n.type],into=graph.edges.filter(e=>e.to===n.id),from=graph.edges.filter(e=>e.from===n.id);
  if(n.type==='input'&&into.length)add('input files cannot receive a connection',n.id);
  if(n.type==='output'&&from.length)add('save result cannot lead to another node',n.id);
  if(n.type!=='input'&&!into.length)add(t.label+' has nothing connected to its input',n.id);
  if(n.type!=='output'&&!from.length)add(t.label+' is not connected to anything after it',n.id);
  if(!t.many&&into.length>1)add(t.label+' takes one connection. use merge videos to combine clips',n.id);
  for(const f of t.fields){const problem=fieldProblem(n,f);if(problem)add(problem,n.id);}
  if(n.type==='trim'||n.type==='gif'){
   const a=parseTime(n.params.start||'0'),b=parseTime(n.params.end);
   if(n.params.end&&b<=a)add('end time must be after the start time',n.id);
  }
 }
 for(const e of graph.edges){
  const a=by.get(e.from),b=by.get(e.to);
  if(b.type==='input'||a.type==='output')continue;
  const problem=a.type==='input'&&b.type==='output'?'add a tool between the input and the result':mismatch(a,b);
  if(problem)add(problem,b.id,e.from+'>'+e.to);
 }
 if(!order(graph))add('the connections form a loop');
 return issues;
}
const article=type=>(type==='audio'||type==='image'?'an ':'a ')+typeNames[type]+' file';
export function fileProblem(node,type){
 const want=node.type==='input'?tools.input.out(node.params):accepted(node);
 return want.includes(type)?'':'this is '+article(type)+'. '+tools[node.type].label+' needs '+list(want);
}
// Follows the given files through a valid graph and reports what would not fit.
export function checkFiles(graph,files){
 const problems=[],by=new Map(graph.nodes.map(n=>[n.id,n])),items=new Map(),sequence=order(graph);
 if(!sequence)return problems;
 for(const id of sequence){
  const n=by.get(id),incoming=n.type==='input'?files.map((f,index)=>({file:index,type:f.kind,name:f.name})):graph.edges.filter(e=>e.to===id).flatMap(e=>items.get(e.from)??[]);
  const good=incoming.filter(item=>{const message=fileProblem(n,item.type);if(message)problems.push({node:id,file:item.file,name:item.name,message});return !message;});
  if(tools[n.type].many){
   if(good.length<2)problems.push({node:id,message:'merge videos needs at least two clips. add more files'});
   else if(good.length>20)problems.push({node:id,message:'merge videos can join up to 20 clips'});
  }
  const type=tools[n.type].out(n.params)[0];
  items.set(id,n.type==='input'?good:tools[n.type].many?(good.length?[{...good[0],type}]:[]):good.map(item=>({...item,type})));
 }
 return problems;
}
export function outputName(template,source,number,extension){
 const base=source.replace(/\.[^.]+$/,'');
 // One pass with a function, so text inside a file name is never treated as a pattern.
 const name=template.replace(/\{(name|number)\}/g,(_,key)=>key==='name'?base:String(number))
  .replace(/[<>:"/\\|?*\u0000-\u001f]/g,'_').replace(/[. ]+$/,'').trim().slice(0,140)||'result';
 return (/^(con|prn|aux|nul|com\d|lpt\d)$/i.test(name)?'_'+name:name)+'.'+extension;
}
export function requestFor(node,media){return tools[node.type].request(node.params,media);}

const chain=steps=>{
 const nodes=[['input',{}],...steps,['output',{}]].map(([type,params],i)=>({id:'n'+(i+1),type,x:40+i*240,y:130,params:{...defaults(type),...params}}));
 return {nodes,edges:nodes.slice(1).map((n,i)=>({from:nodes[i].id,to:n.id}))};
};
export const blankGraph=()=>({nodes:[{id:'n1',type:'input',x:40,y:130,params:defaults('input')},{id:'n2',type:'output',x:520,y:130,params:defaults('output')}],edges:[]});
export const starters=[
 {id:'share',name:'shrink videos for sharing',graph:()=>chain([['compress',{target:10,resolution:'720'}]])},
 {id:'voice',name:'clean voice audio from video',graph:()=>chain([['extract',{format:'wav'}],['clean',{operation:'noise',format:'mp3'}]])},
 {id:'join',name:'join clips into one video',graph:()=>chain([['merge',{}],['codec',{codec:'h264'}]])},
 {id:'social',name:'video, gif and sound in one go',graph:()=>{
  const g=chain([['trim',{end:'10'}],['codec',{codec:'h264'}]]);
  g.nodes[3].params.name='{name}-clip';
  g.nodes.push({id:'n5',type:'gif',x:520,y:290,params:defaults('gif')},{id:'n6',type:'output',x:760,y:290,params:defaults('output')},
   {id:'n7',type:'extract',x:520,y:450,params:defaults('extract')},{id:'n8',type:'output',x:760,y:450,params:defaults('output')});
  g.edges.push({from:'n2',to:'n5'},{from:'n5',to:'n6'},{from:'n2',to:'n7'},{from:'n7',to:'n8'});
  return g;
 }}
];
