export function dimension(w,h,max=32_000_000){
 if(!Number.isSafeInteger(w)||!Number.isSafeInteger(h)||w<1||h<1||w>8192||h>8192||w*h>max)throw new Error('choose dimensions up to 8192 per side and 32 megapixels total');
}
export const axis=(source,target)=>Int32Array.from({length:target},(_,i)=>Math.min(source-1,Math.floor((i+.5)*source/target)));
export function nearest(bytes,w,h,ow,oh,channels=4,progress){
 dimension(w,h);dimension(ow,oh);
 if(![1,4].includes(channels)||bytes.byteLength!==w*h*channels)throw new Error('invalid source pixel buffer');
 const from=channels===4?new Uint32Array(bytes.buffer,bytes.byteOffset,w*h):bytes;
 const to=channels===4?new Uint32Array(ow*oh):new Uint8Array(ow*oh);
 const xs=axis(w,ow),ys=axis(h,oh);
 for(let y=0;y<oh;y++){
  const src=ys[y]*w,dst=y*ow;
  for(let x=0;x<ow;x++)to[dst+x]=from[src+xs[x]];
  if(y%128===0)progress?.(y/oh);
 }
 return new Uint8Array(to.buffer);
}
// Scale2x / EPX, independently implemented from the algorithm at scale2x.it.
export function scale2x(bytes,w,h,progress){
 dimension(w,h);dimension(w*2,h*2);
 const src=new Uint32Array(bytes.buffer,bytes.byteOffset,w*h);
 const out=new Uint32Array(w*h*4);
 for(let y=0;y<h;y++){
  for(let x=0;x<w;x++){
   const k=y*w+x,e=src[k], b=src[y?k-w:k],d=src[x?k-1:k],f=src[x+1<w?k+1:k],h0=src[y+1<h?k+w:k];
   const p=y*w*4+x*2;
   let a=e,c=e,g=e,i=e;
   if(b!==h0&&d!==f){a=d===b?d:e;c=b===f?f:e;g=d===h0?d:e;i=h0===f?f:e;}
   out[p]=a;out[p+1]=c;out[p+w*2]=g;out[p+w*2+1]=i;
  }
  if(y%64===0)progress?.(y/h);
 }
 return new Uint8Array(out.buffer);
}
export function geometry(w,h,{mode='scale',factor=2,width,height,locked=true,snap=true,algorithm='nearest'}){
 if(algorithm==='xbr'||algorithm==='scale2x'){
  const choices=algorithm==='xbr'?[2,3,4]:[2,4,8];
  const n=choices.includes(Number(factor))?Number(factor):2;
  return {w:w*n,h:h*n,factor:n,uneven:false};
 }
 if(mode==='size'&&!locked)return {w:Number(width),h:Number(height),uneven:uneven(w,Number(width))||uneven(h,Number(height))};
 let n=mode==='size'?Number(height!=null?height/h:width/w):Number(factor);
 if(snap&&n>0){
   if(n>=1)n=Math.max(1,Math.round(n));
   else {const valid=Array.from({length:Math.min(w,h)},(_,i)=>i+1).filter(d=>w%d===0&&h%d===0);n=1/valid.reduce((a,b)=>Math.abs(1/b-n)<Math.abs(1/a-n)?b:a,1);}
 }
 const ww=Math.max(1,Math.round(w*n)),hh=Math.max(1,Math.round(h*n));
 return {w:ww,h:hh,factor:n,uneven:uneven(w,ww)||uneven(h,hh)};
}
const uneven=(a,b)=>Math.max(a,b)%Math.min(a,b)!==0;
