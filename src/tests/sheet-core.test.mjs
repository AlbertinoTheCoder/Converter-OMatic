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
// Letters of 3 x 5 cells, drawn with a hard drop shadow so that the letters of a word touch each other.
const GLYPH={a:['111','101','111','101','101'],n:['110','101','101','101','101'],e:['111','100','110','100','111'],x:['101','101','010','101','101'],9:['111','101','111','001','111'],l:['100','100','100','100','111'],o:['111','101','101','101','111'],w:['101','101','101','111','101']};
function shadowed(p,text,x,y,color){
 const cells=[...text].flatMap((c,n)=>GLYPH[c].flatMap((row,j)=>[...row].flatMap((v,i)=>v==='1'?[[x+n*8+i*2,y+j*2]]:[])));
 for(const [u,v] of cells)p.fill(u+2,v+2,2,2,BLACK);for(const [u,v] of cells)p.fill(u,v,2,2,typeof color==='function'?color(v-y):color);
}
const texts=r=>r.boxes.filter(b=>b.kind==='text');
test('labels with a drop shadow are left out, also with a gradient or only two characters',()=>{
 const p=paper(200,110,CLEAR),want=[];
 for(const y of [18,56])for(const x of [6,46,86,126]){p.figure(x,y);want.push([x,y,x+12,y+18]);}
 shadowed(p,'lane',6,2,WHITE);shadowed(p,'lone',86,2,WHITE);shadowed(p,'wax',6,40,WHITE);shadowed(p,'x9',126,40,[255,0,0,255]);shadowed(p,'nolane',6,90,v=>[255,255-v*12,255-v*12,255]);
 const r=p.find();assert.deepEqual(sprites(r),want);assert.ok(texts(r).length>=5);
});
test('one dark rectangle among loose sprites does not turn black into background',()=>{
 const p=paper(200,60,CLEAR).fill(170,8,16,8,BLACK).fill(173,11,2,2,WHITE).fill(177,11,2,2,WHITE).fill(181,11,2,2,WHITE);for(const x of [6,46,86,126])p.figure(x,20);
 const r=p.find();assert.deepEqual(r.cells,[]);for(const x of [6,46,86,126]){assert.equal(at(r,200,x+2,20),0);assert.equal(at(r,200,x,30),0);}
 assert.deepEqual(sprites(r).filter(b=>b[1]===20),[6,46,86,126].map(x=>[x,20,x+12,38]));
});
test('outlined frames that share a border give one box each',()=>{
 const p=paper(240,150,CLEAR);
 for(let i=0;i<4;i++)p.ring(8+i*31,8,32,40,[255,127,39,255]).figure(18+i*31,20);
 for(const x of [10,50,90,130])p.figure(x,70).figure(x,110);
 const r=p.find(),got=sprites(r);assert.deepEqual(got.slice(0,4),[0,1,2,3].map(i=>[9+i*31,9,39+i*31,47]));
 assert.equal(got.length,12);assert.equal(texts(r).length,0);
});
test('a drawing cut by a one pixel gap stays one sprite, equal neighbours do not',()=>{
 const p=paper(200,110,CLEAR).fill(10,10,70,40,BLACK).fill(12,12,66,36,SKIN).fill(10,10,20,14,CLEAR).fill(64,10,16,20,CLEAR).fill(50,30,24,50,BLACK).fill(52,30,20,48,SKIN).fill(50,72,10,8,CLEAR).fill(0,50,200,1,CLEAR);
 for(const x of [100,125])p.fill(x,18,24,10,WHITE).fill(x+7,11,10,24,WHITE).fill(x,17,7,1,BLACK).fill(x+17,17,7,1,BLACK).fill(x,28,7,1,BLACK).fill(x+17,28,7,1,BLACK);
 assert.deepEqual(sprites(p.find()),[[10,10,80,80],[100,11,124,35],[125,11,149,35]]);
});
test('a big part near a bigger drawing keeps its own box',()=>{
 const p=paper(160,170,CLEAR).fill(20,10,80,90,COAT).fill(20,10,20,30,CLEAR).fill(80,60,20,40,CLEAR).fill(50,20,20,30,SKIN).fill(24,106,28,26,COAT).fill(24,106,8,8,CLEAR).fill(30,110,8,8,SKIN);
 assert.deepEqual(sprites(p.find()),[[20,10,100,100],[24,106,52,132]]);
});
test('a small rectangle that overlaps a bigger drawing is a part of it',()=>{
 const p=paper(200,90,CLEAR);for(const x of [10,110])p.fill(x+10,20,30,50,COAT).fill(x,40,60,30,COAT).fill(x+14,24,8,8,SKIN);
 p.fill(56,24,14,8,BLACK).fill(58,27,2,2,WHITE).fill(62,27,2,2,WHITE).fill(66,27,2,2,WHITE);
 assert.deepEqual(sprites(p.find()),[[10,20,70,70],[110,20,170,70]]);
});
test('a gap between two tiles is never exported as an empty sprite',()=>{
 // Two white tiles that touch: the notches between them are page, not drawings.
 const p=paper(160,80,CLEAR).fill(60,10,24,40,WHITE).fill(60,29,1,3,CLEAR).fill(60,10,1,1,CLEAR).fill(60,49,1,1,CLEAR).fill(66,14,12,12,COAT).fill(68,16,4,4,SKIN).fill(66,34,12,12,COAT).fill(68,36,4,4,SKIN).figure(10,20).figure(120,20);
 const r=p.find();for(const [x0,y0,x1,y1] of sprites(r)){let seen=0;for(let y=y0;y<y1;y++)for(let x=x0;x<x1;x++)if(p.rgba[(y*160+x)*4+3]&&!at(r,160,x,y))seen++;assert.ok(seen,[x0,y0,x1,y1].join());}
});
function written(p,text,x,y,color,size=2){
 [...text].forEach((c,n)=>c===' '||GLYPH[c].forEach((row,j)=>[...row].forEach((v,i)=>v==='1'&&p.fill(x+n*size*4+i*size,y+j*size,size,size,color))));
}
const inside=(r,x,y)=>r.boxes.filter(b=>x>=b.x0&&x<b.x1&&y>=b.y0&&y<b.y1).map(b=>b.kind);
const RED=[230,30,40,255];
test('one-colour art is kept: only letters like those of the labels are left out',()=>{
 const p=paper(330,200,CLEAR);for(const x of [10,60,110,160,210])p.figure(x,24);
 written(p,'lane lone',10,6,WHITE);written(p,'nolane wax',130,6,WHITE);
 // Blobs in other colours, as large as letters, and thick white eyes under a label.
 for(const [i,x] of [10,24,38,52].entries())p.fill(x,60+i%2,10,10,[40,180,70,255]).fill(x,60+i%2,3,3,CLEAR);
 written(p,'eel',130,56,WHITE);for(const x of [130,144])p.fill(x,72,10,9,WHITE).fill(x,72,3,3,CLEAR);
 const r=p.find();
 for(const x of [18,32,46,60])assert.deepEqual(inside(r,x,66),['sprite']);
 for(const x of [138,152])assert.deepEqual(inside(r,x,78),['sprite']);
 assert.deepEqual(inside(r,131,57),['text']);assert.deepEqual(inside(r,11,7),['text']);
});
test('big lettering in its own colour is one sprite, not a label',()=>{
 const p=paper(330,120,CLEAR);for(const x of [10,60,110,160,210])p.figure(x,24);
 written(p,'lane lone',10,6,WHITE,1);written(p,'nolane wax',130,6,WHITE,1);written(p,'exwax',10,60,RED,6);
 const r=p.find();assert.deepEqual(sprites(r).filter(b=>b[1]===60),[[10,60,124,90]]);assert.deepEqual(inside(r,11,7),['text']);
});
test('a slanted string is a drawing, a ruler across the sheet is not',()=>{
 const p=paper(200,120,CLEAR);for(const x of [10,60,110])p.figure(x,10);for(let i=0;i<60;i++)p.fill(20+i,40+(i*.9|0),2,2,PLUM);p.fill(0,110,200,1,TEAL);
 const r=p.find();assert.deepEqual(inside(r,50,67),['sprite']);assert.deepEqual(inside(r,50,110),['line']);
});
test('a figure that dissolves over a row of equal steps gives one sprite per step',()=>{
 const p=paper(420,60,CLEAR);let seed=7;const next=n=>(seed=seed*16807%2147483647)%n;
 for(let k=0;k<3;k++)p.fill(5+k*50,8,40,40,COAT).fill(5+k*50,8,8,6,CLEAR).fill(37+k*50,40,8,8,CLEAR).fill(20+k*50,20,8,8,SKIN);
 const want=[[5,8,45,48],[55,8,95,48],[105,8,145,48]];
 for(let k=3;k<8;k++){const x=5+k*50;for(let i=0;i<60-k*6;i++)p.fill(x+next(38),8+next(38),1+next(2),1+next(2),i%2?BLACK:WHITE);p.fill(x,20,1,1,BLACK).fill(x+39,24,1,1,BLACK).fill(x+12,8,1,1,WHITE).fill(x+22,47,1,1,WHITE);want.push([x,8,x+40,48]);}
 assert.deepEqual(sprites(p.find()),want);
});
test('pairs of eyes that repeat along a row are one sprite each',()=>{
 const p=paper(320,60,CLEAR);for(const x of [10,90,170,250])for(const u of [0,12])p.fill(x+u,u?20:23,9,9,RED).fill(x+u+2,u?22:25,3,4,BLACK).fill(x+u,u?20:23,2,2,CLEAR);
 assert.deepEqual(sprites(p.find()),[10,90,170,250].map(x=>[x,20,x+21,32]));
});
test('the loose bits of a face are one sprite next to a silhouette',()=>{
 const p=paper(200,100,CLEAR);written(p,'lane lone',10,4,WHITE);for(const x of [10,120])p.fill(x+4,20,20,50,[60,30,10,255]).fill(x,30,30,20,[60,30,10,255]);
 for(const [x,y,w,h] of [[60,20,6,2],[60,22,2,3],[76,20,6,2],[80,22,2,3],[66,27,10,1],[63,31,2,2],[78,31,2,2],[61,36,3,2],[79,36,3,2]])p.fill(x,y,w,h,WHITE);
 assert.deepEqual(sprites(p.find()),[[10,20,40,70],[60,20,82,38],[120,20,150,70]]);
});
test('a picture made of stripes is not opened like a strip of frames',()=>{
 const p=paper(260,130,CLEAR).fill(20,60,120,50,WHITE);for(const x of [10,60,110,160])p.figure(x,10);
 for(const y of [64,76,90])for(let i=0;i<6;i++)p.fill(20+i*20,y,20,8,[200-i*20,200-i*20,200-i*20,255]);
 assert.deepEqual(sprites(p.find()).filter(b=>b[1]>40),[[20,60,140,110]]);
});
test('outlined frames keep two figures together, also when a figure touches the outline',()=>{
 const p=paper(300,90,CLEAR);for(let i=0;i<4;i++){const x=8+i*61;p.ring(x,8,62,40,[255,127,39,255]).figure(x+6,29).figure(x+40,29);}
 for(const x of [10,60,110])p.figure(x,60);
 assert.deepEqual(sprites(p.find()).slice(0,4),[0,1,2,3].map(i=>[9+i*61,9,69+i*61,47]));
});
test('a credit panel on a sheet of loose drawings is left out',()=>{
 const p=paper(320,160,CLEAR);for(let i=0;i<14;i++)p.figure(10+i%7*40,8+(i/7|0)*30);
 p.fill(150,100,150,50,[50,110,50,255]);written(p,'lane lone',156,106,WHITE);written(p,'nolane',156,124,WHITE);p.figure(270,120);
 const r=p.find();assert.deepEqual(inside(r,152,102),['text']);assert.equal(sprites(r).length,14);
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
// ---- parts, strings, marks and keys
const LEAF=[240,90,10,255],ROSE=[150,60,160,255],GRASS=[40,180,60,255];
/** A short line of dots from one point to another, two pixels thick. */
const thread=(p,x0,y0,x1,y1,c)=>{const n=Math.max(Math.abs(x1-x0),Math.abs(y1-y0));for(let i=0;i<=n;i++)p.fill(Math.round(x0+(x1-x0)*i/n),Math.round(y0+(y1-y0)*i/n),2,2,c);return p;};
const bust=(p,x,y)=>p.fill(x+4,y,16,10,BLACK).fill(x+5,y+1,14,8,SKIN).fill(x,y+10,24,22,BLACK).fill(x+1,y+11,22,20,COAT);

test('frames of nothing but falling petals are cut where the same gap runs through the row',()=>{
 const p=paper(420,110,CLEAR),want=[];written(p,'lane lane',10,6,WHITE);let x=10;
 [44,47,50,53,55,56].forEach((w,k)=>{
  // One petal on each side, the others drift a little from frame to frame.
  const bits=[[0,50+k],[w-5,30+k*2],[9+k,70],[17+k,62-k],[25+k,44+k],[33+k,52-k*2],[20,84]];
  for(const [u,v] of bits)p.fill(x+u,v,5,2,LEAF).fill(x+u+1,v+2,3,2,LEAF);
  want.push([x,x+w]);x+=w+2;
 });
 assert.deepEqual(sprites(p.find()).map(b=>[b[0],b[2]]),want);
});
test('petals around figures in a row stay with their own frame',()=>{
 const p=paper(320,70,CLEAR),want=[],petal=(x,y,w=4)=>p.fill(x,y,w,2,COAT).fill(x+1,y+2,w-2,1,SKIN);
 // The petal at the left edge is closer to the figure before it than to its own.
 let x=10;for(const [k,w] of [46,48,47,46,48,47].entries()){
  p.fill(x+15,16,24,12,BLACK).fill(x+17,18,20,10,SKIN).fill(x+9,26,36,30,BLACK).fill(x+10,27,34,28,COAT);
  petal(x,26+k,3);petal(x+2,42-k,6);petal(x+43,18+k%3,w-43);want.push([x,x+w]);x+=w+2;
 }
 assert.deepEqual(sprites(p.find()).map(b=>[b[0],b[2]]),want);
});
test('two figures that fill one step of a row are one frame when the other frames hold both',()=>{
 const p=paper(480,60,CLEAR),want=[];
 for(let k=0;k<7;k++){const x=6+k*66;bust(p,x,12);bust(p,x+38,12);if(k!==2&&k!==4)p.fill(x+24,30,14,4,BLACK).fill(x+24,31,14,2,SKIN);want.push([x,12,x+62,44]);}
 assert.deepEqual(sprites(p.find()),want);
});
test('two parts that a whole figure shows in the same places are one sprite',()=>{
 const p=paper(190,90,CLEAR),glow=(x,y)=>p.fill(x+2,y,20,14,LEAF).fill(x,y+2,24,10,LEAF).fill(x+4,y+4,4,5,RED).fill(x+15,y+4,4,5,RED).fill(x+4,y+19,18,10,LEAF).fill(x+2,y+21,22,6,LEAF).fill(x+9,y+23,3,3,RED);
 p.fill(14,8,50,70,BLACK).fill(8,16,62,54,BLACK);glow(24,20);glow(120,30);
 assert.deepEqual(sprites(p.find()),[[8,8,70,78],[120,30,144,59]]);
});
test('a pair of mirrored marks is one sprite',()=>{
 const p=paper(140,60,CLEAR);bust(p,10,10);for(const [x,f] of [[60,1],[90,-1]])for(let i=0;i<3;i++)p.fill(f>0?x+i*2:x+4-i*2,20+i,1,3,ROSE);
 assert.deepEqual(sprites(p.find())[1],[60,20,95,25]);assert.equal(sprites(p.find()).length,2);
});
const stringSheet=()=>{
 const p=paper(260,120,CLEAR);p.fill(40,10,60,60,BLACK).fill(42,12,56,56,SKIN).fill(50,26,10,10,COAT).fill(40,10,12,12,CLEAR);
 thread(p,99,50,126,100,ROSE);thread(p,150,10,190,60,ROSE);thread(p,190,70,150,110,ROSE);thread(p,200,10,240,70,ROSE);thread(p,242,20,202,64,ROSE);
 return p;
};
test('a string that touches a drawing and strings that cross are sprites of their own',()=>{
 const got=sprites(stringSheet().find());
 assert.ok(got.some(b=>b.join()==='40,10,100,70'),JSON.stringify(got));assert.ok(got.some(b=>b[2]===128&&b[3]===102&&b[0]>=99),JSON.stringify(got));
 assert.ok(got.some(b=>b.join()==='200,10,242,72'),JSON.stringify(got));assert.ok(got.some(b=>b.join()==='202,20,244,66'),JSON.stringify(got));assert.equal(got.length,6);
});
test('a cut sprite leaves out the pixels of a neighbour that reaches into its box',()=>{
 const p=stringSheet(),r=p.find(),b=r.boxes.find(b=>b.x0===200&&b.y1===72),seen=c=>{let n=0;for(let i=3;i<c.rgba.length;i+=4)if(c.rgba[i])n++;return n;};
 const own=cutBox(p.rgba,r.bg,260,b),{x0,y0,x1,y1}=b,plain=cutBox(p.rgba,r.bg,260,{x0,y0,x1,y1});
 assert.ok(seen(plain)>seen(own)*1.5);assert.equal(own.rgba[(30*own.w+20)*4+3],plain.rgba[(30*own.w+20)*4+3]);
 // A box that was moved or resized by hand shows everything it covers.
 assert.equal(seen(cutBox(p.rgba,r.bg,260,{...b,y1:y1-1})),seen(cutBox(p.rgba,r.bg,260,{x0,y0,x1,y1:y1-1})));
});
test('a small piece in foreign colours next to a figure is a sprite of its own',()=>{
 const p=paper(160,60,CLEAR),bit=(x,c,d)=>p.fill(x+1,12,6,8,c).fill(x,14,8,4,c).fill(x+2,14,3,3,d);bust(p,10,10);bit(37,LEAF,RED);bust(p,90,10);bit(117,BLACK,SKIN);
 assert.deepEqual(sprites(p.find()),[[10,10,34,42],[37,12,45,20],[90,10,125,42]]);
});
test('two icons of one size stay two icons',()=>{
 const p=paper(120,40,CLEAR);for(const x of [10,23])p.fill(x+2,10,8,12,BLACK).fill(x,13,12,6,BLACK).fill(x+3,13,6,6,WHITE);bust(p,70,4);
 assert.deepEqual(sprites(p.find()).filter(b=>b[0]<60),[[10,10,22,22],[23,10,35,22]]);
});
test('the cells of a bar belong to each other and not to the drawing above',()=>{
 const p=paper(120,60,CLEAR).fill(14,8,20,18,WHITE).fill(10,12,29,10,WHITE);
 for(let i=0;i<3;i++)p.fill(10+i*9,27,8,8,ROSE).fill(10+i*9,28,8,6,WHITE);p.fill(10,27,1,1,CLEAR).fill(10,34,1,1,CLEAR).fill(35,27,1,1,CLEAR).fill(35,34,1,1,CLEAR);p.fill(22,34,2,1,CLEAR);bust(p,70,4);
 const got=sprites(p.find());assert.ok(got.some(b=>b.join()==='10,27,36,35'),JSON.stringify(got));assert.ok(got.some(b=>b.join()==='10,8,39,26'),JSON.stringify(got));
});
test('spare parts on one line above other drawings belong to none of them',()=>{
 const p=paper(200,80,CLEAR),leaf=x=>p.fill(x+1,6,4,7,BLACK).fill(x,8,6,4,BLACK).fill(x+2,8,2,3,COAT);
 bust(p,10,16);bust(p,60,16);for(const x of [12,26,66,104])leaf(x);
 assert.deepEqual(sprites(p.find()).map(b=>b.join()).sort(),['10,16,34,48','104,6,110,13','12,6,18,13','26,6,32,13','60,16,84,48','66,6,72,13']);
});
test('a coloured line around some of many equal frames is left off',()=>{
 const p=paper(300,60,CLEAR),want=[];
 for(let k=0;k<6;k++){const x=10+k*46;if(k===1||k===4)p.fill(x-1,9,42,42,k===1?LEAF:GRASS);p.fill(x,10,40,40,BLACK).fill(x+12,16,16,20,WHITE).fill(x+15,20,3,3,BLACK);want.push([x,10,x+40,50]);}
 assert.deepEqual(sprites(p.find()),want);
});
test('palettes and the key of a sheet are labels',()=>{
 const p=paper(240,110,PLUM);for(const x of [10,56,102,148])p.fill(x,6,40,46,TEAL).figure(x+13,26);
 [BLACK,ROSE,LEAF,SKIN,COAT,WHITE].forEach((c,i)=>p.fill(200+i%2*4,8+(i>>1)*4,4,4,c));
 for(const y of [66,84]){p.fill(10,y,14,14,TEAL).fill(13,y+3,8,8,y===66?LEAF:COAT);written(p,'lane',26,y+4,WHITE);}
 const r=p.find();assert.deepEqual(sprites(r),[10,56,102,148].map(x=>[x,6,x+40,52]));
 for(const k of ['200,8,208,20','10,66,24,80','10,84,24,98'])assert.ok(r.boxes.some(b=>b.kind==='text'&&[b.x0,b.y0,b.x1,b.y1].join()===k),k);
});
test('two frames that only a stray line connects are two frames',()=>{
 const p=paper(300,150,PLUM),want=[];for(const x of [10,72,134,196]){p.fill(x,6,60,60,TEAL).figure(x+20,26);want.push([x,6,x+60,66]);}
 for(const x of [10,72]){p.fill(x,76,60,59,TEAL).figure(x+20,100);want.push([x,76,x+60,136]);}p.fill(12,135,122,1,TEAL);
 assert.deepEqual(sprites(p.find()),want);
});
test('two versions of one picture with the same parts are cut the same way',()=>{
 const p=paper(700,80,CLEAR),block=(x,w)=>p.fill(x+5,10,w-10,30,RED).fill(x,15,w,20,RED).fill(x+6,18,w-12,14,SKIN);
 // The line under the words holds them together. In the second version it has a hole.
 const line=(x0,x1)=>p.fill(x0,44,x1-x0,4,RED).fill(x0,45,x1-x0,2,SKIN).fill(x0-4,6,3,42,RED).fill(x0-4,44,5,4,RED).fill(x1+1,6,3,42,RED).fill(x1-1,44,5,4,RED);
 for(let i=0;i<9;i++)block(10+i*31,30);line(10,288);
 for(let i=0;i<9;i++)if(i!==5)block(360+i*31,30);line(360,514);line(546,638);
 assert.deepEqual(sprites(p.find()).map(b=>[b[0],b[2]]),[[6,292],[356,642]]);
});
test('the loose last lines of a picture that fades out in stripes stay with it',()=>{
 const p=paper(400,70,CLEAR).fill(10,10,60,26,COAT).fill(10,10,8,4,CLEAR).fill(40,30,4,6,CLEAR);for(const y of [37,39])p.fill(10,y,60,1,COAT);bust(p,110,10);
 assert.deepEqual(sprites(p.find()),[[10,10,70,40],[110,10,134,42]]);
});
test('falling apart figures in two rows close below each other stay in their rows',()=>{
 const p=paper(330,80,CLEAR),dust=(x,y,n)=>{for(let i=0;i<n;i++)p.fill(x+i*7%24,y+i*5%12,2,2,i%2?COAT:BLACK);};
 // The first figure is so tall that its row reaches into the row below.
 bust(p,10,10);p.fill(14,42,16,16,BLACK).fill(15,42,14,15,COAT);
 for(let k=1;k<5;k++)bust(p,10+k*40,10);for(let k=1;k<5;k++)p.fill(10+k*40,46,20,12,BLACK).fill(13+k*40,44,14,12,COAT);
 dust(210,26,9);dust(210,46,9);p.fill(214,12,12,10,COAT).fill(216,10,8,12,BLACK);
 const got=sprites(p.find());assert.ok(!got.some(b=>b[0]>=205&&b[1]<40&&b[3]>44),JSON.stringify(got));assert.ok(got.some(b=>b[0]>=205&&b[1]===10&&b[3]>36),JSON.stringify(got));
});
test('a letter that caught a pixel of another colour is a part of its label',()=>{
 const p=paper(200,90,PLUM);for(const x of [10,56,102,148])p.fill(x,30,40,46,TEAL).figure(x+13,50);
 written(p,'lane lane',10,6,WHITE);p.fill(40,8,1,1,RED);const r=p.find();
 assert.deepEqual(sprites(r),[10,56,102,148].map(x=>[x,30,x+40,76]));
});
test('a palette with one pixel for each colour is a label',()=>{
 const p=paper(120,60,CLEAR);[BLACK,ROSE,LEAF,SKIN,COAT,WHITE,TEAL,PLUM].forEach((c,i)=>p.fill(60+i%2,10+(i>>1),1,1,c));bust(p,10,10);bust(p,80,10);
 assert.deepEqual(sprites(p.find()),[[10,10,34,42],[80,10,104,42]]);
});
