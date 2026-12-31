// Drives the real spritesheet cutter in Chrome. Run from src/: node tests/qa/sheet-browser-qa.mjs [screenshot folder]
// CONVERTER_SHEET_DIR=<folder> also cuts every PNG in that folder and keeps the ZIP files next to the screenshots.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp,mkdir,writeFile,readFile,readdir,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {deflateSync} from 'node:zlib';
import {once} from 'node:events';
import {encodePng} from '../../app/sheet-core.mjs';

const {chromium}=await import(pathToFileURL(process.env.CONVERTER_PLAYWRIGHT_PATH||String.raw`E:\projects\WebProjects\Recall\node_modules\playwright-core\index.mjs`));
const dir=await mkdtemp(join(tmpdir(),'converter-sheet-ui-')),shots=process.argv[2]?resolve(process.argv[2]):dir,port=8879,origin='http://127.0.0.1:'+port;
await mkdir(shots,{recursive:true});await writeFile(join(dir,'settings.json'),JSON.stringify({hardwareAcceleration:false}));

// Made-up sheets: framed figures with a label, loose figures, and a plain 16 px grid.
const CLEAR=[0,0,0,0],TEAL=[0,128,128,255],PLUM=[120,40,110,255],INK=[24,20,34,255],SKIN=[240,190,150,255],COAT=[70,90,200,255],SCARF=[230,70,80,255];
function paper(w,h,c){const rgba=new Uint8Array(w*h*4),p={w,h,rgba,fill(x,y,a,b,c){for(let j=y;j<y+b;j++)for(let i=x;i<x+a;i++)rgba.set(c,(j*w+i)*4);return p;},
 figure(x,y,step=0){return p.fill(x+3,y,10,10,INK).fill(x+4,y+1,8,8,SKIN).fill(x+6,y+4,1,2,INK).fill(x+9,y+4,1,2,INK).fill(x+1,y+10,14,12,INK).fill(x+2,y+11,12,10,COAT).fill(x+3,y+10,10,2,SCARF).fill(x+2+step,y+22,4,3,INK).fill(x+10-step,y+22,4,3,INK);},
 letters(x,y,n){for(let i=0;i<n;i++)p.fill(x+i*7,y,1,8,CLEAR.map(()=>255)).fill(x+i*7,y+(i%3)*3,5,1,[255,255,255,255]).fill(x+i*7+4,y+2,1,6,[255,255,255,255]);return p;}};return p.fill(0,0,w,h,c);}
const save=async(p,name)=>writeFile(join(dir,name),await encodePng(p,d=>new Uint8Array(deflateSync(d))));
const framed=paper(260,150,PLUM).letters(10,6,9);for(let r=0;r<2;r++)for(let c=0;c<5;c++)framed.fill(10+c*48,22+r*62,44,56,TEAL).figure(24+c*48,42+r*62,c%3);
const loose=paper(240,120,CLEAR);for(let r=0;r<2;r++)for(let c=0;c<6;c++)loose.figure(10+c*38,14+r*52,c%2);
const tiles=paper(64,32,CLEAR);for(let i=0;i<7;i++)tiles.fill(i%4*16+2,(i>>2)*16+2,12,12,i%2?COAT:SCARF);
await save(framed,'framed.png');await save(loose,'loose.png');await save(tiles,'tiles.png');await writeFile(join(dir,'broken.png'),(await readFile(join(dir,'tiles.png'))).subarray(0,70));await writeFile(join(dir,'notes.txt'),'hello');

const child=spawn(process.execPath,['app/server.mjs'],{env:{...process.env,CONVERTER_QA_PORT:String(port),CONVERTER_DATA_DIR:dir},windowsHide:true,stdio:['ignore','pipe','inherit']});
await once(child.stdout,'data');
const browser=await chromium.launch({executablePath:process.env.CONVERTER_CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
const problems=[];
function unzip(zip){const files=new Map();let end=zip.length-22,at=zip.readUInt32LE(end+16);for(let i=zip.readUInt16LE(end+10);i--;){const n=zip.readUInt16LE(at+28),from=zip.readUInt32LE(at+42),size=zip.readUInt32LE(at+20);files.set(zip.toString('utf8',at+46,at+46+n),zip.subarray(from+30+n,from+30+n+size));at+=46+n+zip.readUInt16LE(at+30);}return files;}
try{
 const page=await browser.newPage({viewport:{width:1440,height:1000},acceptDownloads:true});page.setDefaultTimeout(9000);
 page.on('pageerror',e=>problems.push(e.message));page.on('console',m=>{// Update checks exist only in the installed app.
  if(m.type()==='error'&&!m.location().url.includes('/api/distribution/'))problems.push(m.text());});
 const s=page.locator('#sheet-tool'),shot=name=>page.screenshot({path:join(shots,name+'.png')}),act=name=>s.locator('[data-do="'+name+'"]:visible').first().click();
 const count=async()=>Number((await s.locator('.sh-tabs li.on .sh-count').textContent()).replace(/\D/g,'')||NaN),tab=name=>s.locator('.sh-tabs li button[title^="'+name+'"]').click();
 const settled=()=>page.waitForFunction(()=>{const n=[...document.querySelectorAll('.sh-tabs .sh-count')];return n.length&&n.every(c=>c.textContent!=='…')&&!document.querySelector('.sh-stage.busy');},null,{timeout:180000});
 const fits=async()=>{await s.locator('[data-do=fit]').click();await page.waitForTimeout(350);};
 // The same whole-pixel fit the page uses, so sheet positions can be clicked.
 const spot=async(w,h,x,y)=>{const b=await s.locator('.sh-stage').boundingBox();const room=b.height-72;let z=Math.min((b.width-24)/w,room/h,8);z=z>=1?Math.floor(z):z;return [b.x+(b.width-w*z)/2+x*z,b.y+60+(room-h*z)/2+y*z];};
 const click=async(p,options)=>{await page.mouse.click(...p,options);await page.waitForTimeout(40);},drag=async(a,b)=>{await page.mouse.move(...a);await page.mouse.down();await page.mouse.move((a[0]+b[0])/2,(a[1]+b[1])/2,{steps:4});await page.mouse.move(...b,{steps:4});await page.mouse.up();await page.waitForTimeout(50);};
 const download=async go=>{const [d]=await Promise.all([page.waitForEvent('download',{timeout:240000}),go()]);return {name:d.suggestedFilename(),data:await readFile(await d.path())};};
 const picked=()=>s.locator('.sh-pick strong').textContent(),name=()=>s.locator('.sh-one strong').textContent(),note=()=>s.locator('.sh-note').textContent();

 await page.goto(origin);await page.locator('[data-tool=sheet]').click();assert.equal(await page.locator('#title').textContent(),'spritesheet cutter');await page.waitForTimeout(400);await shot('1-empty');
 const input=s.locator('input[type=file]');
 await input.setInputFiles(join(dir,'notes.txt'));assert.match(await s.locator('.sh-error').textContent(),/not images/);
 await input.setInputFiles(['framed.png','loose.png','tiles.png','broken.png'].map(n=>join(dir,n)));await settled();await page.waitForTimeout(500);
 assert.equal(await count(),10);assert.deepEqual(await s.locator('.sh-tabs .sh-count').allTextContents(),['10','12','7','failed']);await shot('2-framed');

 // Labels stay out until they are asked for.
 assert.match(await s.locator('.sh-left').textContent(),/1 label/);await s.locator('[data-left=text]').click();assert.equal(await count(),11);await act('undo');assert.equal(await count(),10);
 // Frames keep their size; "drawings" cuts tight; undo brings the frames back.
 const F=(x,y)=>spot(260,150,x,y);
 await click(await F(30,50));assert.equal(await picked(),'44 × 56');assert.equal(await name(),'framed_001.png');await shot('3-selected');
 await s.locator('[data-find=drawings]').click();await settled();assert.equal(await count(),10);await click(await F(32,50));assert.equal(await picked(),'14 × 25');await act('undo');await settled();await click(await F(30,50));assert.equal(await picked(),'44 × 56');

 // Tighten, split, merge, delete, leave out, undo and redo.
 await act('tighten');assert.equal(await picked(),'14 × 25');await page.keyboard.press('Control+z');
 await click(await F(30,50));await page.mouse.move(...await F(80,50));await page.keyboard.down('Shift');await click(await F(80,50));await page.keyboard.up('Shift');assert.equal(await picked(),'2 selected');
 await act('merge');assert.equal(await count(),9);assert.equal(await picked(),'92 × 56');await act('split');assert.equal(await count(),10);assert.equal(await picked(),'2 selected');
 await page.keyboard.press('Delete');assert.equal(await count(),8);await page.keyboard.press('Control+z');assert.equal(await count(),10);await page.keyboard.press('Control+y');assert.equal(await count(),8);await page.keyboard.press('Control+z');await page.keyboard.press('Control+z');await page.keyboard.press('Control+z');assert.equal(await count(),10);
 await click(await F(30,50));await act('toggle');assert.equal(await count(),9);await page.mouse.dblclick(...await F(30,50));assert.equal(await count(),10);
 // Move with the mouse and the keyboard, resize by a corner.
 await click(await F(80,50));const before=await name();await drag(await F(80,40),await F(80,44));await page.keyboard.press('ArrowRight');assert.equal(await picked(),'44 × 56');assert.equal(before,'framed_002.png');
 await drag(await F(58+44+1,22+56+4),await F(58+44+1-10,22+56+4-6));assert.equal(await picked(),'34 × 50');for(let i=0;i<3;i++)await act('undo');
 // Draw a new box and cut one with the knife.
 await page.keyboard.press('d');await drag(await F(2,130),await F(8,146));assert.equal(await count(),11);assert.equal(await picked(),'6 × 16');await act('undo');
 await page.keyboard.press('k');await page.mouse.move(...await F(132,30));await page.waitForTimeout(80);await shot('4-knife');await click(await F(132,30));assert.equal(await count(),11);await act('undo');await page.keyboard.press('v');
 // Marquee and select all.
 await drag(await F(3,18),await F(100,40));assert.equal(await picked(),'2 selected');await page.keyboard.press('Control+a');assert.equal(await picked(),'10 selected');await page.keyboard.press('Escape');assert.ok(await s.locator('.sh-pick').evaluate(e=>e.classList.contains('away')));
 // Colours: remove one, pick it again from the sheet, then go back to automatic.
 await s.locator('[data-colors=cells] .sh-chip button').click();await settled();assert.equal(await s.locator('[data-colors=cells] .sh-chip').count(),0);
 await s.locator('[data-colors=cells] .sh-add').click();assert.match(await note(),/inside a frame/);await click(await F(14,26));await settled();assert.match(await s.locator('[data-colors=cells] .sh-chip').textContent(),/#008080/);assert.equal(await count(),10);
 await act('reset-colors');await settled();assert.equal(await count(),10);
 for(const h of ['clear','keep','auto']){await s.locator('[data-holes='+h+']').click();await settled();assert.equal(await count(),10);}
 // Cut view, zoom to the mouse, hand tool.
 await s.locator('[data-view=cut]').click();await page.waitForTimeout(100);await shot('5-cut-view');await s.locator('[data-view=sheet]').click();
 const zoom=()=>s.locator('.sh-zoom output').textContent(),was=await zoom();await page.mouse.move(...await F(30,50));await page.mouse.wheel(0,-200);await page.waitForTimeout(400);assert.notEqual(await zoom(),was);
 await page.keyboard.press('h');await drag(await F(100,60),await F(120,70));await page.keyboard.press('v');await fits();assert.equal(await zoom(),was);

 // The join distance and one drawing per box on a loose sheet.
 await tab('loose.png');await settled();await page.waitForTimeout(300);assert.equal(await count(),12);
 const gap=s.locator('#sh-gap');await gap.focus();for(let i=0;i<27;i++)await page.keyboard.press('ArrowRight');await gap.blur();await settled();assert.equal(await count(),2);await act('undo');await settled();assert.equal(await count(),12);
 // Grid: cell size, columns and rows, a bad value, and an empty cell that is skipped.
 await tab('tiles.png');await settled();await s.locator('[data-find=grid]').click();await settled();
 for(const k of ['width','height']){await s.locator('[data-grid='+k+']').fill('16');await s.locator('[data-grid='+k+']').press('Tab');await settled();}
 assert.equal(await count(),7);assert.match(await s.locator('.sh-left').textContent(),/1 empty frame/);await shot('6-grid');
 await s.locator('[data-by=count]').click();await settled();await s.locator('[data-grid=columns]').fill('2');await s.locator('[data-grid=columns]').press('Tab');await settled();await s.locator('[data-grid=rows]').fill('1');await s.locator('[data-grid=rows]').press('Tab');await settled();assert.equal(await count(),2);
 await s.locator('[data-grid=margin]').fill('-3');await s.locator('[data-grid=margin]').press('Tab');assert.match(await note(),/whole number/);
 await s.locator('[data-find=auto]').click();await settled();assert.equal(await count(),7);
 await tab('broken.png');assert.match(await note(),/damaged/);await s.locator('.sh-tabs [aria-label="close broken"]').click();

 // Exports: one PNG, one sheet, all sheets. The pixels must be the sheet's own.
 await tab('framed.png');await settled();await page.waitForTimeout(300);await fits();await click(await F(30,50));
 const one=await download(()=>act('save-one'));assert.equal(one.name,'framed_001.png');
 const zip=await download(()=>act('save'));assert.equal(zip.name,'framed.zip');const files=unzip(zip.data);assert.deepEqual([...files.keys()],Array.from({length:10},(_,i)=>'framed_'+String(i+1).padStart(3,'0')+'.png'));assert.ok(files.get('framed_001.png').equals(one.data));
 const pixels=png=>page.evaluate(async b=>{const i=await createImageBitmap(new Blob([Uint8Array.from(atob(b),c=>c.charCodeAt(0))])),c=new OffscreenCanvas(i.width,i.height).getContext('2d');c.drawImage(i,0,0);return {w:i.width,h:i.height,d:[...c.getImageData(0,0,i.width,i.height).data]};},png.toString('base64'));
 const got=await pixels(one.data);assert.equal(got.w,44);assert.equal(got.h,56);for(let y=0;y<56;y++)for(let x=0;x<44;x++){const i=((y+22)*260+x+10)*4,src=[...framed.rgba.slice(i,i+4)];assert.deepEqual(got.d.slice((y*44+x)*4,(y*44+x)*4+4),src.join()===TEAL.join()?CLEAR:src);}
 await s.locator('[data-k=trim]').evaluate(e=>e.click());const trimmed=await download(()=>act('save'));assert.equal(unzip(trimmed.data).get('framed_001.png').readUInt32BE(16),14);await s.locator('[data-k=trim]').evaluate(e=>e.click());
 const every=await download(()=>act('save-all'));assert.equal(every.name,'sprites.zip');assert.equal(unzip(every.data).size,29);assert.ok(unzip(every.data).has('loose/loose_012.png'));
 await page.waitForTimeout(300);await shot('7-saved');

 // Narrow windows never scroll sideways.
 for(const width of [1001,701,390]){await page.setViewportSize({width,height:900});await page.waitForTimeout(400);assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),width+' px scrolls sideways');await fits();await page.screenshot({path:join(shots,'width-'+width+'.png'),fullPage:true});}
 await page.setViewportSize({width:1440,height:1000});

 // Closing every sheet brings the start screen back, and dropping a file works there.
 while(await s.locator('.sh-tabs .sh-x').count())await s.locator('.sh-tabs .sh-x').first().click();assert.ok(await s.locator('.drop').isVisible());
 const data=await page.evaluateHandle(b=>{const d=new DataTransfer();d.items.add(new File([Uint8Array.from(atob(b),c=>c.charCodeAt(0))],'dropped.png',{type:'image/png'}));return d;},(await readFile(join(dir,'loose.png'))).toString('base64'));
 await s.locator('.drop').dispatchEvent('drop',{dataTransfer:data});await settled();assert.equal(await count(),12);
 // Other tools keep their own page, and coming back keeps the sheet.
 await page.locator('[data-tool=pixel]').click();assert.ok(await s.isHidden());await page.locator('[data-tool=sheet]').click();assert.equal(await count(),12);

 if(process.env.CONVERTER_SHEET_DIR){
  const root=process.env.CONVERTER_SHEET_DIR,list=(await readdir(root)).filter(n=>/\.png$/i.test(n)).sort();
  await s.locator('.sh-tabs .sh-x').first().click();const start=Date.now();await input.setInputFiles(list.map(n=>join(root,n)));
  // The page has to keep answering while the worker is busy.
  await page.evaluate(()=>{window.slow=0;let last=performance.now();const tick=()=>{const t=performance.now();window.slow=Math.max(window.slow,t-last);last=t;window.timer=requestAnimationFrame(tick);};tick();});
  await settled();console.log('all sheets read in',Date.now()-start,'ms; longest frame',Math.round(await page.evaluate(()=>window.slow)),'ms');
  const counts=await s.locator('.sh-tabs .sh-count').allTextContents();let total=0;
  await mkdir(join(shots,'sheets'),{recursive:true});
  for(let i=0;i<list.length;i++){
   await page.evaluate(()=>{window.slow=0;});await tab(list[i]);await settled();await page.waitForTimeout(150);const n=await count();assert.equal(String(n),counts[i]);await page.waitForTimeout(150);await shot('sheets/'+list[i].replace(/\.png$/i,''));
   const slow=Math.round(await page.evaluate(()=>window.slow)),t=Date.now(),z=await download(()=>act('save'));const files=unzip(z.data);assert.equal(files.size,n);total+=n;
   await writeFile(join(shots,'sheets',z.name),z.data);console.log(list[i].padEnd(18),n,'sprites, zip',(z.data.length/1024|0)+' kB in',Date.now()-t,'ms, longest frame',slow,'ms');
  }
  await page.evaluate(()=>{window.slow=0;});const t=Date.now(),z=await download(()=>act('save-all'));assert.equal(unzip(z.data).size,total);console.log('save all:',total,'sprites in',Date.now()-t,'ms, longest frame',Math.round(await page.evaluate(()=>window.slow)),'ms');await writeFile(join(shots,'sheets','sprites.zip'),z.data);await shot('8-all-sheets');
 }
 assert.deepEqual(problems,[]);console.log('sheet browser QA passed; screenshots in',shots);
}finally{await browser.close();child.kill();await once(child,'exit').catch(()=>{});if(shots!==dir)await rm(dir,{recursive:true,force:true});}
