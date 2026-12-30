import test from 'node:test';
import assert from 'node:assert/strict';
import {nearest,scale2x,dimension} from '../app/pixel-core.mjs';
function sprite(w,h){return new Uint8Array(Array.from({length:w*h},(_,i)=>[i%256,(i*53)%256,(i*91)%256,[0,32,128,255][i%4]]).flat());}
for(let n=1;n<=8;n++)test('nearest '+n+'x preserves each RGBA byte, including hidden RGB',()=>{
 const input=sprite(16,16),k=16*n,out=nearest(input,16,16,k,k);
 assert.equal(out.length,k*k*4);
 for(let y=0;y<k;y++)for(let x=0;x<k;x++)assert.deepEqual(out.slice((y*k+x)*4,(y*k+x+1)*4),input.slice((Math.floor(y/n)*16+Math.floor(x/n))*4,(Math.floor(y/n)*16+Math.floor(x/n)+1)*4));
});
test('fractional scaling is center-aligned and repeatable',()=>{
 const input=sprite(16,16),out=nearest(input,16,16,23,23);
 assert.equal(out.length,23*23*4);
 assert.deepEqual(out,nearest(input,16,16,23,23));
 for(let y=0;y<23;y++)for(let x=0;x<23;x++)assert.equal(out[(y*23+x)*4],Math.floor((y+.5)*16/23)*16+Math.floor((x+.5)*16/23));
});
test('indexed data scales without changing the original indices',()=>assert.deepEqual([...nearest(Uint8Array.of(7,3),2,1,6,3,1)],[7,7,7,3,3,3,7,7,7,3,3,3,7,7,7,3,3,3]));
test('allocation guard rejects oversized outputs',()=>assert.throws(()=>dimension(8000,8000),/32 megapixels/));
test('scale2x obeys EPX corner rule without introducing a color',()=>{
 const px=Uint32Array.of(1,2,1,2,8,1,1,1,1),buf=new Uint8Array(px.buffer);
 const out=new Uint32Array(scale2x(buf,3,3).buffer);
 assert.equal(out[2*6+2],2);assert.equal(out[2*6+3],8);
 assert.ok(out.every(v=>px.includes(v)));assert.notDeepEqual(out,new Uint32Array(nearest(buf,3,3,6,6).buffer));
});