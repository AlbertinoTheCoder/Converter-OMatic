import test from 'node:test';
import assert from 'node:assert/strict';
import {deflateSync,inflateSync} from 'node:zlib';
import {indexColors,detect,readingOrder,contentBox,gridBoxes,splitBox,cutBox,spriteNames,sheetNames,encodePng,zipFiles,crc32} from '../app/sheet-core.mjs';

const CLEAR=[0,0,0,0],TEAL=[0,128,128,255],PLUM=[120,40,110,255],BLACK=[0,0,0,255],WHITE=[255,255,255,255],SKIN=[240,190,150,255],COAT=[70,90,200,255];
function paper(w,h,color){
 const rgba=new Uint8Array(w*h*4);
 const p={w,h,rgba,fill(x,y,fw,fh,c){for(let j=y;j<y+fh;j++)for(let i=x;i<x+fw;i++)rgba.set(c,(j*w+i)*4);return p;},
  ring(x,y,rw,rh,c){return p.fill(x,y,rw,1,c).fill(x,y+rh-1,rw,1,c).fill(x,y,1,rh,c).fill(x+rw-1,y,1,rh,c);},
  // A small figure, 12 x 18: outline, face and coat.
  figure(x,y){return p.fill(x+2,y,8,8,BLACK).fill(x+3,y+1,6,6,SKIN).fill(x,y+8,12,10,BLACK).fill(x+1,y+9,10,8,COAT);},
  find(options){return detect(indexColors(rgba,w,h),options);}};
 return p.fill(0,0,w,h,color);
}
const sprites=r=>readingOrder(r.boxes.filter(b=>b.kind==='sprite')).map(({x0,y0,x1,y1})=>[x0,y0,x1,y1]);
const at=(r,w,x,y)=>r.bg[y*w+x];

test('loose sprites on a transparent sheet get tight boxes in reading order',()=>{
 const p=paper(160,90,CLEAR);for(const y of [6,50])for(const x of [8,48,88,128])p.figure(x,y+(x===48?2:0));
 assert.deepEqual(sprites(p.find()),[6,50].flatMap(y=>[8,48,88,128].map(x=>[x,y+(x===48?2:0),x+12,y+18+(x===48?2:0)])));
});
test('a background in any colour is found without looking at one corner only',()=>{
 for(const color of [TEAL,PLUM,WHITE,BLACK]){
  const p=paper(150,80,color).fill(0,0,9,5,SKIN);for(const x of [20,60,100])p.fill(x,30,14,20,SKIN).fill(x+3,34,8,8,COAT);
  const got=sprites(p.find());for(const x of [20,60,100])assert.ok(got.some(b=>b.join()===[x,30,x+14,50].join()),color+' '+JSON.stringify(got));
 }
});
test('frames in their own colour keep their full size',()=>{
 const p=paper(200,120,PLUM);for(const y of [10,64])for(const x of [10,56,102,148])p.fill(x,y,40,46,TEAL).figure(x+13,y+20);
 const r=p.find();assert.deepEqual(sprites(r),[10,64].flatMap(y=>[10,56,102,148].map(x=>[x,y,x+40,y+46])));
 assert.equal(at(r,200,11,11),1);assert.equal(at(r,200,30,40),0);
});
test('blocky sprites stay whole next to real frames and without any',()=>{
 const p=paper(220,60,CLEAR);for(const x of [10,56,102])p.fill(x,6,40,46,TEAL).figure(x+13,26);p.figure(160,20).figure(190,20);
 assert.deepEqual(sprites(p.find()).slice(-2),[[160,20,172,38],[190,20,202,38]]);
});
test('"drawings" ignores the frames and cuts each figure on its own',()=>{
 const p=paper(200,60,PLUM);for(const x of [10,56,102,148])p.fill(x,6,40,46,TEAL).figure(x+13,26);
 assert.deepEqual(sprites(p.find({frames:false})),[10,56,102,148].map(x=>[x+13,26,x+25,44]));
});
test('enclosed background is cleared, but black, white and grey inside a sprite stay',()=>{
 // A round body with a window in it, so it cannot be taken for a frame.
 const body=(p,x,c)=>p.fill(x+4,10,12,24,COAT).fill(x,14,20,16,COAT).fill(x+6,16,8,8,c);
 const p=paper(120,50,TEAL);for(const x of [10,50,90])body(p,x,TEAL);
 assert.equal(at(p.find(),120,20,20),1);assert.equal(at(p.find({holes:false}),120,20,20),0);
 const q=paper(120,50,BLACK);for(const x of [10,50,90])body(q,x,BLACK);
 assert.equal(at(q.find(),120,20,20),0);assert.equal(at(q.find({holes:true}),120,20,20),1);
});
test('chosen background colours replace the automatic ones',()=>{
 const p=paper(90,40,TEAL).fill(10,10,20,20,PLUM).figure(14,11).figure(60,11),plum=(PLUM[0]|PLUM[1]<<8|PLUM[2]<<16|255<<24)>>>0,teal=(TEAL[0]|TEAL[1]<<8|TEAL[2]<<16|255<<24)>>>0;
 const r=p.find({page:[teal],cells:[plum]});assert.deepEqual(r.page,[teal]);assert.deepEqual(r.cells,[plum]);assert.equal(at(r,90,11,28),1);
});
test('join distance decides whether loose parts are one sprite',()=>{
 const p=paper(120,40,CLEAR);for(const x of [6,66])p.figure(x,10).figure(x+18,10);
 assert.equal(sprites(p.find({gap:0})).length,4);assert.equal(sprites(p.find({gap:8})).length,2);
});
test('a sheet of one-colour icons is not mistaken for labels',()=>{
 const p=paper(110,40,TEAL);for(const x of [10,40,70])p.fill(x+4,8,8,20,WHITE).fill(x,12,16,12,WHITE);
 assert.deepEqual(sprites(p.find()),[10,40,70].map(x=>[x,8,x+16,28]));
});
test('an empty sheet and a single pixel do not fail',()=>{
 assert.deepEqual(sprites(paper(30,30,TEAL).find()),[]);assert.deepEqual(sprites(paper(1,1,CLEAR).find()),[]);
 assert.deepEqual(sprites(paper(30,30,CLEAR).fill(9,9,3,3,COAT).find()),[[9,9,12,12]]);
});
test('grid takes a cell size or a count, with margin and spacing',()=>{
 assert.deepEqual(gridBoxes(70,36,{width:32,height:32,margin:1,spacing:2}),[{x0:1,y0:1,x1:33,y1:33},{x0:35,y0:1,x1:67,y1:33}]);
 assert.equal(gridBoxes(100,50,{columns:5,rows:2}).length,10);assert.deepEqual(gridBoxes(100,50,{columns:5,rows:2})[6],{x0:20,y0:25,x1:40,y1:50});
 assert.throws(()=>gridBoxes(10,10,{width:20,height:20}),/do not fit/);assert.throws(()=>gridBoxes(10,10,{width:1.5,height:2}),/whole numbers/);assert.throws(()=>gridBoxes(4000,4000,{width:1,height:1}),/20,000/);
});
test('splitting a box gives one box per drawing',()=>{
 const p=paper(80,40,CLEAR).figure(5,10).figure(50,10),{bg}=p.find();
 assert.deepEqual(splitBox(bg,80,{x0:0,y0:0,x1:80,y1:40}).map(b=>[b.x0,b.x1]),[[5,17],[50,62]]);
 const one={x0:0,y0:0,x1:30,y1:40};assert.deepEqual(splitBox(bg,80,one),[one]);assert.deepEqual(contentBox(bg,80,one),{x0:5,y0:10,x1:17,y1:28});
});
test('cut pixels are copied exactly and the PNG file is valid',async()=>{
 const p=paper(40,30,TEAL).figure(10,6).fill(12,14,2,2,[9,200,30,77]),{bg}=p.find(),cut=cutBox(p.rgba,bg,40,{x0:8,y0:4,x1:24,y1:26});
 for(let y=0;y<22;y++)for(let x=0;x<16;x++){const i=(y+4)*40+x+8;assert.deepEqual([...cut.rgba.slice((y*16+x)*4,(y*16+x)*4+4)],bg[i]?CLEAR:[...p.rgba.slice(i*4,i*4+4)]);}
 const png=await encodePng(cut,data=>new Uint8Array(deflateSync(data))),v=new DataView(png.buffer);
 assert.equal(v.getUint32(16),16);assert.equal(v.getUint32(20),22);const size=v.getUint32(33),raw=inflateSync(png.slice(41,41+size));
 for(let y=0;y<22;y++)assert.deepEqual([...raw.slice(y*65+1,y*65+65)],[...cut.rgba.slice(y*64,y*64+64)]);
 assert.equal(crc32(Buffer.from('123456789')),0xcbf43926);
});
test('zip lists every file with matching sizes and checksums',()=>{
 const files=[{name:'a_001.png',data:Uint8Array.of(1,2,3)},{name:'çà/b_001.png',data:Uint8Array.of(9)}],zip=Buffer.concat(zipFiles(files).map(p=>Buffer.from(p))),end=zip.length-22;
 assert.equal(zip.readUInt32LE(end),0x06054b50);assert.equal(zip.readUInt16LE(end+10),2);let at=zip.readUInt32LE(end+16);
 for(const f of files){assert.equal(zip.readUInt32LE(at),0x02014b50);const n=zip.readUInt16LE(at+28),from=zip.readUInt32LE(at+42);assert.equal(zip.toString('utf8',at+46,at+46+n),f.name);assert.equal(zip.readUInt32LE(at+16),crc32(f.data));assert.deepEqual([...zip.subarray(from+30+n,from+30+n+f.data.length)],[...f.data]);at+=46+n;}
});
test('names are safe for Windows and never repeat',()=>{
 assert.deepEqual(sheetNames(['hero.png','Hero.webp','a:b?.png','.png']),['hero','Hero-2','a_b_','sheet']);
 assert.deepEqual(spriteNames('hero',2),['hero_001.png','hero_002.png']);assert.equal(spriteNames('x',1200).at(-1),'x_1200.png');
});
