self.window=self;
importScripts('/pixel/pako.js','/pixel/upng.js','/pixel/omggif.js');
const core=import('/pixel/core.mjs');
let state;
const send=(kind,data={},buffers=[])=>self.postMessage({kind,...data},buffers);
const stage=(text,progress=null)=>send('progress',{text,progress});
const tag=(b,i,n=4)=>String.fromCharCode(...b.subarray(i,i+n));
const png=(b)=>b.length>24&&b[0]===137&&tag(b,1,3)==='PNG';
const gif=(b)=>b.length>13&&tag(b,0,3)==='GIF';
const webp=(b)=>b.length>16&&tag(b,0)==='RIFF'&&tag(b,8)==='WEBP';
const jpeg=(b)=>b[0]===255&&b[1]===216&&b[2]===255;
const pngSig=Uint8Array.of(137,80,78,71,13,10,26,10);
function chunk(type,payload){
 const head=new Uint8Array(8),tail=new Uint8Array(4);new DataView(head.buffer).setUint32(0,payload.length);
 for(let i=0;i<4;i++)head[i+4]=type.charCodeAt(i);
 let crc=-1;
 for(let i=4;i<8;i++)crc=(crc>>>8)^crcTable[(crc^head[i])&255];
 for(const a of payload)crc=(crc>>>8)^crcTable[(crc^a)&255];
 new DataView(tail.buffer).setUint32(0,(crc^-1)>>>0);
 return [head,payload,tail];
}
const crcTable=Uint32Array.from({length:256},(_,c)=>{for(let i=0;i<8;i++)c=(c>>>1)^((c&1)?0xedb88320:0);return c>>>0;});
async function encodePng(data,w,h,palette){
 const ihdr=new Uint8Array(13),v=new DataView(ihdr.buffer);
 v.setUint32(0,w);v.setUint32(4,h);ihdr[8]=8;ihdr[9]=palette?3:6;
 const stride=w*(palette?1:4);
 const rows=new ReadableStream({pull(controller){
   const y=this.row||0;if(y>=h){controller.close();return;}
   const end=Math.min(h,y+64),buf=new Uint8Array((end-y)*(stride+1));
   for(let i=y;i<end;i++)buf.set(data.subarray(i*stride,(i+1)*stride),(i-y)*(stride+1)+1);
   this.row=end;controller.enqueue(buf);
 }});
 const compressed=new Uint8Array(await new Response(rows.pipeThrough(new CompressionStream('deflate'))).arrayBuffer());
 const extra=palette?[...chunk('PLTE',palette.colors),...(palette.alpha.length?chunk('tRNS',palette.alpha):[])]:[];
 return new Blob([pngSig,...chunk('IHDR',ihdr),...extra,...chunk('IDAT',compressed),...chunk('IEND',new Uint8Array())],{type:'image/png'});
}
function readPng(buf,dimension){
 const b=new Uint8Array(buf),v=new DataView(buf);
 dimension(v.getUint32(16),v.getUint32(20),16_000_000);
 if(b[24]>8)throw new Error('16-bit png is not supported in this 8-bit pixel tool');
 for(let i=8;i+12<=b.length;){const n=v.getUint32(i);if(n>b.length-i-12)throw new Error('invalid png chunk');if(tag(b,i+4)==='acTL')throw new Error('animated png is not supported here. use gif to preserve animation');i+=12+n;}
 const o=UPNG.decode(buf),rgba=new Uint8Array(UPNG.toRGBA8(o)[0]);
 const result={w:o.width,h:o.height,rgba};
 if(o.ctype===3){
  const indices=new Uint8Array(o.width*o.height),row=Math.ceil(o.width*o.depth/8),mask=(1<<o.depth)-1;
  for(let y=0;y<o.height;y++)for(let x=0;x<o.width;x++)indices[y*o.width+x]=(o.data[y*row+Math.floor(x*o.depth/8)]>>(8-o.depth-(x*o.depth)%8))&mask;
  result.indexed={indices,colors:Uint8Array.from(o.tabs.PLTE),alpha:Uint8Array.from(o.tabs.tRNS||[])};
 }
 return result;
}
async function webDecode(buf,type,dimension){
 if(!self.ImageDecoder){
   const response=await fetch('/api/pixel-decode',{method:'POST',headers:{'X-Converter':'1','Content-Type':type},body:buf});
   if(!response.ok)throw new Error(await response.text());
   return readPng(await response.arrayBuffer(),dimension);
 }
 const decoder=new ImageDecoder({data:buf,type,colorSpaceConversion:'none'});
 try{
  await decoder.tracks.ready;
  if(decoder.tracks.selectedTrack.frameCount>1)throw new Error('animated webp is not supported here. use gif to preserve animation');
  const {image}=await decoder.decode();
  try{
   const w=image.codedWidth,h=image.codedHeight;dimension(w,h,16_000_000);
   const rgba=new Uint8Array(w*h*4);
   await image.copyTo(rgba,{format:'RGBA',layout:[{offset:0,stride:w*4}]});
   return {w,h,rgba};
  }finally{image.close();}
 }finally{decoder.close();}
}
function gifOut(src,ow,oh,axes,dimension){
 const {gifReader:r,bytes}=src;const xs=axes(src.w,ow),ys=axes(src.h,oh);
 const frames=r.numFrames();if(ow*oh*frames>64_000_000||src.w*src.h*frames>64_000_000)throw new Error('this animation is too large at the selected scale');
 const palette=(offset,n)=>Array.from({length:n},(_,i)=>(bytes[offset+i*3]<<16)|(bytes[offset+i*3+1]<<8)|bytes[offset+i*3+2]);
 const config={};
 if(bytes[10]&128){config.palette=palette(13,1<<((bytes[10]&7)+1));if(bytes[11])config.background=bytes[11];}
 if(r.loopCount()!=null)config.loop=r.loopCount();
 const out=new Uint8Array(Math.min(140_000_000,Math.ceil(ow*oh*frames*1.6)+frames*1100+4096));
 const wr=new GifWriter(out,ow,oh,config);
 const rgba=new Uint8Array(src.w*src.h*4);
 const first=(map,x)=>{let l=0,h=map.length;while(l<h){const m=(l+h)>>>1;if(map[m]<x)l=m+1;else h=m;}return l;};
 for(let i=0;i<frames;i++){
  const f=r.frameInfo(i);
  if(f.x+f.width>src.w||f.y+f.height>src.h||!f.palette_size)throw new Error('invalid gif frame');
  const x=first(xs,f.x),x1=first(xs,f.x+f.width),y=first(ys,f.y),y1=first(ys,f.y+f.height);
  if(x===x1||y===y1){wr.addFrame(0,0,1,1,Uint8Array.of(0),{palette:[0,0],delay:f.delay,transparent:0});continue;}
  rgba.fill(0);r.decodeAndBlitFrameRGBA(i,rgba);
  const p=palette(f.palette_offset,f.palette_size),map=new Map(p.map((c,i)=>[c,i]).filter(([,i])=>i!==f.transparent_index));
  const ww=x1-x,hh=y1-y,patch=new Uint8Array(ww*hh);
  for(let j=0;j<hh;j++)for(let k=0;k<ww;k++){
   const at=(ys[y+j]*src.w+xs[x+k])*4;
   patch[j*ww+k]=rgba[at+3]?map.get((rgba[at]<<16)|(rgba[at+1]<<8)|rgba[at+2]):f.transparent_index??0;
  }
  wr.addFrame(x,y,ww,hh,patch,{palette:p,delay:f.delay,disposal:Math.min(3,f.disposal),...(f.transparent_index!=null?{transparent:f.transparent_index}:{})});
  if(wr.getOutputBufferPosition()>=out.length-1)throw new Error('the exported gif exceeds the memory limit');
  stage('scaling gif frame '+(i+1)+' of '+frames,(i+1)/frames*.96);
 }
 const length=wr.end();
 if(length>=out.length)throw new Error('the exported gif exceeds the memory limit');
 return new Blob([out.subarray(0,length)],{type:'image/gif'});
}
let glsl;
async function cleanEdge(data,w,h,ow,oh){
 if(!self.OffscreenCanvas)throw new Error('cleanedge needs a browser with offscreen webgl 2');
 const canvas=new OffscreenCanvas(ow,oh),gl=canvas.getContext('webgl2',{alpha:true,antialias:false,premultipliedAlpha:false});
 if(!gl)throw new Error('cleanedge needs webgl 2. use nearest neighbor or scale2x on this device');
 const max=gl.getParameter(gl.MAX_TEXTURE_SIZE),vp=gl.getParameter(gl.MAX_VIEWPORT_DIMS);
 if(Math.max(w,h)>max||ow>vp[0]||oh>vp[1])throw new Error('this image exceeds your gpu limits for cleanedge');
 glsl??=await (await fetch('/pixel/cleanedge.glsl')).text();
 const vertex='#version 300 es\nvoid main(){vec2 p=vec2(float((gl_VertexID << 1) & 2),float(gl_VertexID & 2));gl_Position=vec4(p*2.-1.,0.,1.);}';
 const fragment='#version 300 es\nprecision highp float;\nuniform sampler2D iChannel0;\nuniform vec3 iResolution;\nuniform vec2 targetResolution;\nout vec4 result;\n'+glsl+'\nvoid main(){mainImage(result,gl_FragCoord.xy*iResolution.xy/targetResolution);}';
 const shader=(type,source)=>{const s=gl.createShader(type);gl.shaderSource(s,source);gl.compileShader(s);if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw new Error('cleanedge shader did not compile on this gpu: '+gl.getShaderInfoLog(s));return s;};
 const program=gl.createProgram();gl.attachShader(program,shader(gl.VERTEX_SHADER,vertex));gl.attachShader(program,shader(gl.FRAGMENT_SHADER,fragment));gl.linkProgram(program);
 if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw new Error('cleanedge shader could not link');
 gl.useProgram(program);gl.viewport(0,0,ow,oh);gl.disable(gl.DITHER);gl.disable(gl.BLEND);
 const texture=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,texture);
 for(const p of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])gl.texParameteri(gl.TEXTURE_2D,p,gl.CLAMP_TO_EDGE);
 for(const p of [gl.TEXTURE_MAG_FILTER,gl.TEXTURE_MIN_FILTER])gl.texParameteri(gl.TEXTURE_2D,p,gl.NEAREST);
 gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,w,h,0,gl.RGBA,gl.UNSIGNED_BYTE,data);
 gl.uniform3f(gl.getUniformLocation(program,'iResolution'),w,h,1);
 gl.uniform2f(gl.getUniformLocation(program,'targetResolution'),ow,oh);
 gl.drawArrays(gl.TRIANGLES,0,3);
 const output=new Uint8Array(ow*oh*4);gl.readPixels(0,0,ow,oh,gl.RGBA,gl.UNSIGNED_BYTE,output);
 if(gl.getError()!==gl.NO_ERROR)throw new Error('the gpu could not render this cleanedge output');
 gl.getExtension('WEBGL_lose_context')?.loseContext();
 return output;
}
self.onmessage=async({data:m})=>{
 try{
  const c=await core;
  if(m.action==='load'){
   const raw=new Uint8Array(m.bytes);
   stage('decoding source');
   if(png(raw))state=readPng(m.bytes,c.dimension);
   else if(gif(raw)){const r=new GifReader(raw);c.dimension(r.width,r.height,16_000_000);state={w:r.width,h:r.height,gifReader:r,bytes:raw};}
   else if(webp(raw)||jpeg(raw))state=await webDecode(m.bytes,webp(raw)?'image/webp':'image/jpeg',c.dimension);
   else throw new Error('choose a png, jpg, webp or gif');
   send('loaded',{w:state.w,h:state.h,frames:state.gifReader?.numFrames()??1,gif:!!state.gifReader,indexed:!!state.indexed});return;
  }
  if(m.action!=='render'||!state)throw new Error('load an image first');
  const {ow,oh,algorithm}=m,{w,h,rgba,indexed}=state;
  c.dimension(ow,oh);
  let blob;
  if(state.gifReader){
   if(algorithm!=='nearest')throw new Error('animated gif uses nearest neighbor to preserve its frame palettes');
   blob=gifOut(state,ow,oh,c.axis,c.dimension);
  }else{
   const progress=v=>stage('scaling pixels',v*.88);
   stage('scaling pixels',0);
   let out,keepPalette;
   if(algorithm==='nearest'){keepPalette=indexed;out=c.nearest(indexed?.indices||rgba,w,h,ow,oh,indexed?1:4,progress);}
   else if(algorithm==='scale2x'){
    if(ow/w!==oh/h||![2,4,8].includes(ow/w))throw new Error('choose 2x, 4x or 8x');
    out=rgba;for(let multiplier=1;w*multiplier<ow;multiplier*=2)out=c.scale2x(out,w*multiplier,h*multiplier,progress);
   }else if(algorithm==='xbr'){
    if(ow/w!==oh/h||![2,3,4].includes(ow/w))throw new Error('choose 2x, 3x or 4x');
    const xbr=await import('/pixel/xbr.mjs');
    out=new Uint8Array(xbr['xbr'+ow/w+'x'](new Uint32Array(rgba.buffer,rgba.byteOffset,w*h),w,h,{blendColors:true,scaleAlpha:true}).buffer);
   }else if(algorithm==='cleanedge')out=await cleanEdge(rgba,w,h,ow,oh);
   else throw new Error('unknown pixel algorithm');
   stage('encoding lossless png',.91);
   blob=await encodePng(out,ow,oh,keepPalette);
  }
  send('result',{blob,w:ow,h:oh});
 }catch(e){send('error',{message:String(e?.message||e).toLowerCase()});}
};
