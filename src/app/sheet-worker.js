// Reads, cuts and packs spritesheets away from the page, so big sheets never freeze it.
self.window=self;
importScripts('/pixel/pako.js','/pixel/upng.js');
const core=import('/sheet/core.mjs');
const MAX_SIDE=16384,MAX_PIXELS=48_000_000,MAX_BYTES=64*1024*1024;
let kept=null; // the last sheet, so changing a setting does not decode it again

function checkSize(w,h){
 if(!w||!h)throw new Error('this file is not a readable image');
 if(w>MAX_SIDE||h>MAX_SIDE||w*h>MAX_PIXELS)throw new Error('sheets can be up to 16,384 px per side and 48 megapixels');
}
/** PNG is decoded by hand: a browser canvas may change colours that are partly transparent. */
function readPng(buffer){
 const view=new DataView(buffer);checkSize(view.getUint32(16),view.getUint32(20));
 const image=UPNG.decode(buffer);
 return {w:image.width,h:image.height,rgba:new Uint8Array(UPNG.toRGBA8(image)[0])};
}
async function readOther(buffer,type){
 if(self.ImageDecoder&&await ImageDecoder.isTypeSupported(type)){
  const decoder=new ImageDecoder({data:buffer,type,colorSpaceConversion:'none',premultiplyAlpha:'none'});
  try{
   const {image}=await decoder.decode();
   try{
    const w=image.displayWidth,h=image.displayHeight;checkSize(w,h);
    const rgba=new Uint8Array(w*h*4);await image.copyTo(rgba,{format:'RGBA',rect:image.visibleRect,layout:[{offset:0,stride:w*4}]});
    return {w,h,rgba};
   }finally{image.close();}
  }finally{decoder.close();}
 }
 const bitmap=await createImageBitmap(new Blob([buffer],{type}),{colorSpaceConversion:'none',premultiplyAlpha:'none'});
 try{
  checkSize(bitmap.width,bitmap.height);
  const context=new OffscreenCanvas(bitmap.width,bitmap.height).getContext('2d',{willReadFrequently:true});context.drawImage(bitmap,0,0);
  return {w:bitmap.width,h:bitmap.height,rgba:new Uint8Array(context.getImageData(0,0,bitmap.width,bitmap.height).data.buffer)};
 }finally{bitmap.close();}
}
async function load(key,file){
 if(kept?.key===key)return kept;
 kept=null;
 if(file.size>MAX_BYTES)throw new Error('sheets are limited to 64 mb');
 const buffer=await file.arrayBuffer(),b=new Uint8Array(buffer),{indexColors}=await core;let image;
 const png=b.length>24&&b[0]===137&&b[1]===80&&b[2]===78&&b[3]===71,gif=b[0]===71&&b[1]===73&&b[2]===70,webp=b[8]===87&&b[9]===69&&b[10]===66&&b[11]===80,jpg=b[0]===255&&b[1]===216,bmp=b[0]===66&&b[1]===77;
 if(!png&&!gif&&!webp&&!jpg&&!bmp)throw new Error('choose a png, webp, gif, bmp or jpg image');
 try{image=png?readPng(buffer):await readOther(buffer,'image/'+(gif?'gif':webp?'webp':bmp?'bmp':'jpeg'));}
 catch(e){throw /up to|readable/.test(e.message)?e:new Error('this image is damaged or not supported');}
 return kept={key,...image,sheet:indexColors(image.rgba,image.w,image.h)};
}
const deflate=async data=>new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer());

const actions={
 async detect({key,file,options,pixels}){
  const {detect}=await core,s=await load(key,file),found=detect(s.sheet,options);
  // The page gets its own copy of the pixels; the worker keeps the original for cutting.
  const result={w:s.w,h:s.h,boxes:found.boxes,page:found.page,cells:found.cells,bg:found.bg};
  if(pixels)result.rgba=s.rgba.slice();
  return [result,[found.bg.buffer,...(pixels?[result.rgba.buffer]:[])]];
 },
 async cut({id,sheets,zip}){
  const {detect,contentBox,cutBox,hiddenIn,encodePng,zipFiles}=await core,files=[],total=sheets.reduce((n,s)=>n+s.boxes.length,0);let done=0,told=0;
  for(const {key,file,options,boxes,names,trim} of sheets){
   const s=await load(key,file),{bg}=detect(s.sheet,options);
   for(let i=0;i<boxes.length;i++){
    files.push({name:names[i],data:await encodePng(cutBox(s.rgba,bg,s.w,trim&&contentBox(bg,s.w,boxes[i])||boxes[i],hiddenIn(boxes[i])),deflate)});done++;
    if(performance.now()-told>80){told=performance.now();self.postMessage({id,progress:done/total});}
   }
  }
  return [{blob:zip?new Blob(zipFiles(files),{type:'application/zip'}):new Blob([files[0].data],{type:'image/png'})},[]];
 }
};
let queue=Promise.resolve();
self.onmessage=({data})=>{queue=queue.then(async()=>{
 try{const [result,buffers]=await actions[data.action](data);self.postMessage({id:data.id,result},buffers);}
 catch(e){self.postMessage({id:data.id,error:e?.message||'something went wrong with this sheet'});}
});};
