// Drives the real workflow builder in Chrome. Run from src/: node tests/qa/workflow-browser-qa.mjs [screenshot folder]
import assert from 'node:assert/strict';
import {spawn,execFileSync} from 'node:child_process';
import {mkdtemp,mkdir,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {once} from 'node:events';

const {chromium}=await import(pathToFileURL(process.env.CONVERTER_PLAYWRIGHT_PATH||String.raw`E:\projects\WebProjects\Recall\node_modules\playwright-core\index.mjs`));
const dir=await mkdtemp(join(tmpdir(),'converter-workflow-ui-')),shots=process.argv[2]?resolve(process.argv[2]):dir,port=8877,origin='http://127.0.0.1:'+port;
await mkdir(shots,{recursive:true});
await writeFile(join(dir,'settings.json'),JSON.stringify({hardwareAcceleration:false}));
const ff=(...a)=>execFileSync('ffmpeg',['-hide_banner','-v','error','-y',...a]);
for(const [name,s] of [['holiday.mp4',3],['beach.mp4',2]])ff('-f','lavfi','-i','testsrc2=size=320x180:rate=30','-f','lavfi','-i','sine=440','-t',String(s),'-c:v','libx264','-preset','ultrafast','-c:a','aac',join(dir,name));
ff('-f','lavfi','-i','testsrc2=size=1280x720:rate=60','-t','40','-c:v','libx264','-preset','ultrafast',join(dir,'long.mp4'));
ff('-f','lavfi','-i','testsrc2=size=64x64','-frames:v','1',join(dir,'photo.png'));
const child=spawn(process.execPath,['app/server.mjs'],{env:{...process.env,CONVERTER_QA_PORT:String(port),CONVERTER_DATA_DIR:dir},windowsHide:true,stdio:['ignore','pipe','inherit']});
await once(child.stdout,'data');
const browser=await chromium.launch({executablePath:process.env.CONVERTER_CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
const problems=[];
try{
 const page=await browser.newPage({viewport:{width:1440,height:1000}});page.setDefaultTimeout(8000);
 page.on('pageerror',e=>problems.push(e.message));page.on('console',m=>{// Update checks exist only in the installed app.
  if(m.type()==='error'&&!/status of (400|409)/.test(m.text())&&!m.location().url.includes('/api/distribution/'))problems.push(m.text());});
 const shot=name=>page.screenshot({path:join(shots,name+'.png')}),w=page.locator('#workflow-tool');
 const add=type=>w.locator('[data-add='+type+']').click(),titles=()=>w.locator('.fx-node strong').allTextContents(),wires=()=>w.locator('.fx-hit').count();
 const node=(name,n=0)=>w.locator('.fx-node',{has:page.locator('strong',{hasText:new RegExp('^'+name+'$')})}).nth(n);
 const mid=async l=>{const b=await l.boundingBox();return [b.x+b.width/2,b.y+b.height/2];};
 const drag=async(a,b)=>{await page.mouse.move(...a);await page.mouse.down();await page.mouse.move((a[0]+b[0])/2,(a[1]+b[1])/2,{steps:5});await page.mouse.move(...b,{steps:5});await page.mouse.up();await page.waitForTimeout(60);};
 const files=(...names)=>w.locator('input[type=file]').setInputFiles(names.map(n=>join(dir,n)));
 const finished=()=>w.locator('[data-cancel]').waitFor({state:'hidden',timeout:40000});
 await page.goto(origin);await page.locator('[data-tool=workflow]').click();
 assert.equal(await page.locator('#title').textContent(),'workflow builder');await page.waitForTimeout(300);await shot('1-empty');assert.equal(await page.locator('.nav-hint').textContent(),'saved workflows appear here');
 assert.ok(await w.locator('[data-run]').isDisabled());

 // Clicking tools builds a connected chain between input and result.
 await add('trim');await add('extract');assert.equal(await wires(),3);
 // Drag a tool from the list onto the line between two nodes.
 await page.waitForTimeout(450);
 const p=await mid(node('trim video').locator('.out')),q=await mid(node('extract audio').locator('.in'));
 await w.locator('[data-add=codec]').scrollIntoViewIfNeeded();
 await drag(await mid(w.locator('[data-add=codec]')),[(p[0]+q[0])/2,(p[1]+q[1])/2]);
 assert.equal(await wires(),4);assert.equal((await titles()).length,5);
 // A connection that does not fit is refused with a reason.
 await add('upscale');assert.match(await w.locator('.fx-note').textContent(),/upscale image needs image/);
 await page.waitForTimeout(450);
 const count=await wires();await node('trim video').locator('.out').scrollIntoViewIfNeeded();
 await drag(await mid(node('trim video').locator('.out')),await mid(node('upscale image').locator('.in')));
 assert.match(await w.locator('.fx-note').textContent(),/needs image, but trim video gives video/);assert.equal(await wires(),count);await shot('2-refused');
 await node('upscale image').click({position:{x:80,y:20}});await page.keyboard.press('Delete');assert.equal((await titles()).length,5);
 await page.keyboard.press('Control+z');assert.equal((await titles()).length,6);await page.keyboard.press('Control+y');assert.equal((await titles()).length,5);
 // Settings update the node, and a bad value is explained and blocks the run.
 await node('trim video').click({position:{x:80,y:20}});
 const end=w.locator('[data-field=end] input');await end.fill('soon');assert.match(await w.locator('.fx-side .fx-issues').textContent(),/end time must be seconds/);assert.ok(await end.evaluate(e=>e===document.activeElement));
 await end.fill('1.5');await end.press('Tab');assert.match(await node('trim video').textContent(),/0 → 1\.5/);
 await node('extract audio').click({position:{x:80,y:20}});await w.locator('[data-field=format] select').selectOption('wav');assert.ok(await w.locator('[data-field=bitrate]').isHidden());
 // Detach a line by pulling it off its input, then connect it again by hand.
 await drag(await mid(node('extract audio').locator('.in')),[700,700]);assert.equal(await wires(),3);
 await drag(await mid(node('change codec').locator('.out')),await mid(node('extract audio')));assert.equal(await wires(),4);

 // Save, rename, copy, reload, open and delete.
 const name=w.locator('.fx-name'),state=w.locator('.fx-dirty'),menu=w.locator('.fx-menu'),dialog=w.locator('dialog');
 await name.fill('voice from clips');await w.getByRole('button',{name:'save',exact:true}).click();await page.waitForFunction(()=>document.querySelector('.fx-dirty').textContent==='saved');
 await name.fill('voice notes');await name.press('Enter');await w.locator('.fx-note',{hasText:'renamed'}).waitFor();
 await w.getByRole('button',{name:'save a copy'}).click();await dialog.locator('input').fill('Voice Notes');await dialog.locator('[data-yes]').click();await dialog.locator('.error-text',{hasText:'already exists'}).waitFor();
 await dialog.locator('input').fill('second');await dialog.locator('[data-yes]').click();await dialog.waitFor({state:'hidden'});
 await page.reload();await page.locator('[data-tool=workflow]').click();await w.locator('.fx-node').first().waitFor();
 assert.equal(await name.inputValue(),'second');assert.equal(await wires(),4);await page.waitForFunction(()=>document.querySelector('.fx-dirty').textContent==='saved');
 await w.getByRole('button',{name:'open',exact:true}).click();await menu.getByRole('button',{name:'rename second'}).click();await dialog.locator('input').fill('third');await dialog.locator('[data-yes]').click();await dialog.waitFor({state:'hidden'});await shot('3-menu');
 await menu.getByRole('button',{name:'delete third'}).click();await dialog.locator('[data-yes]').click();await dialog.waitFor({state:'hidden'});assert.equal(await menu.getByText('third',{exact:true}).count(),0);
 await menu.getByRole('button',{name:'voice notes',exact:true}).click();
 // The deleted workflow only lives on the canvas now, so opening another one asks first.
 await dialog.locator('[data-yes]',{hasText:'discard'}).click();await page.waitForFunction(()=>document.querySelector('.fx-name').value==='voice notes');

 // Run a batch that includes a file that does not fit.
 await files('holiday.mp4','beach.mp4','photo.png');await w.locator('[data-files] .status.error',{hasText:'this is an image file'}).waitFor();
 await w.locator('[data-run]:enabled').click();await w.locator('[data-cancel]').waitFor();await finished();
 assert.match(await w.locator('[data-why]').textContent(),/finished with problems\. 2 results ready/);assert.equal(await w.locator('[data-results] li').count(),2);assert.equal(await w.locator('[data-errors] li').count(),1);
 const wait=page.waitForEvent('download');await w.locator('[data-results] a').first().click();assert.equal((await wait).suggestedFilename(),'holiday-output.wav');
 const zip=page.waitForEvent('download');await w.locator('[data-zip]').click();assert.equal((await zip).suggestedFilename(),'workflow-results.zip');
 await page.evaluate(()=>scrollTo(0,0));await shot('4-batch');
 await w.getByRole('button',{name:'remove photo.png'}).click();assert.equal(await w.locator('.fx-node[data-state]').count(),0);
 // Results stay available after an edit, but are marked as old and the old errors are gone.
 assert.ok(await w.locator('[data-old]').isVisible());assert.equal(await w.locator('[data-errors] li').count(),0);
 const again=page.waitForEvent('download');await w.locator('[data-zip]').click();await again;

 // Branching example, with a long file: watch progress, reload in the middle, then cancel.
 const open=async text=>{await w.getByRole('button',{name:'open',exact:true}).click();await menu.getByRole('button',{name:text}).click();};
 await open('video, gif and sound in one go');await page.waitForTimeout(200);await shot('5-branches');
 await w.locator('[data-run]:enabled').click();await finished();assert.equal(await w.locator('[data-results] li').count(),6,await w.locator('[data-errors]').textContent());assert.equal(await w.locator('.fx-node[data-state=done]').count(),8);await shot('6-done');
 await w.getByRole('button',{name:'new',exact:true}).click();await add('codec');await w.locator('[data-field=codec] select').selectOption('hevc');await w.locator('[data-clear]').click();await files('long.mp4');
 await w.locator('[data-run]:enabled').click();await page.waitForFunction(()=>{const e=document.querySelector('.fx-node[data-state=running] .fx-run i');return e&&parseInt(e.style.width)>0;},null,{timeout:20000});await shot('7-running');
 assert.ok(await w.locator('[data-add=trim]').isDisabled());await page.keyboard.press('Delete');assert.equal((await titles()).length,3);
 await page.reload();await page.locator('[data-tool=workflow]').click();await w.locator('[data-cancel]').click();await finished();
 assert.match(await w.locator('[data-why]').textContent(),/cancelled\. nothing was saved/);

 // Zoom, keyboard use and small screens.
 await node('change codec').focus();const x0=await node('change codec').evaluate(e=>e.style.transform);await page.keyboard.press('ArrowRight');assert.notEqual(await node('change codec').evaluate(e=>e.style.transform),x0);
 await w.getByRole('button',{name:'zoom in'}).click();await w.getByRole('button',{name:'fit to view'}).click();
 for(const width of [1100,390]){await page.setViewportSize({width,height:844});await page.waitForTimeout(250);assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'page overflows at '+width);await w.getByRole('button',{name:'fit to view'}).click();await page.waitForTimeout(400);await shot('8-width-'+width);}
 // Other tools still open normally afterwards.
 await page.setViewportSize({width:1440,height:1000});await page.locator('[data-tool=convert]').click();assert.ok(await page.locator('#local-tools').isVisible());assert.ok(await w.isHidden());assert.ok(await page.locator('.history').isVisible());
 // Saved workflows have their own page in the sidebar.
 const nav=page.locator('#workflow-list .nav-btn'),names=()=>nav.locator('.nav-text').allTextContents(),pages=page.locator('#workflow-page'),mine=pages.locator('.fx-page:visible'),title=()=>page.locator('#title').textContent();
 const builder=page.locator('[data-tool=workflow]'),store=(name,graph)=>page.evaluate(async([name,graph])=>{const r=await fetch('/api/workflows',{method:'POST',headers:{'X-Converter':'1','Content-Type':'application/json'},body:JSON.stringify({name,graph})});if(!r.ok)throw new Error(await r.text());return (await r.json()).id;},[name,graph]);
 const pageRun=()=>mine.locator('[data-cancel]').waitFor({state:'hidden',timeout:40000}),pageFiles=(...list)=>mine.locator('input[type=file]').setInputFiles(list.map(n=>join(dir,n)));
 assert.deepEqual(await names(),['voice notes']);
 await nav.first().click();assert.equal(await title(),'voice notes');assert.ok(await w.isHidden());
 assert.deepEqual(await mine.locator('.fx-step strong').allTextContents(),['input files','trim video','change codec','extract audio','save result']);await shot('9-page');
 await pageFiles('holiday.mp4','beach.mp4','photo.png');await mine.locator('[data-files] .status.error',{hasText:'this is an image file'}).waitFor();
 await mine.locator('[data-run]:enabled').click();await mine.locator('[data-cancel]').waitFor();await pageRun();
 assert.match(await mine.locator('[data-why]').textContent(),/finished with problems\. 2 results ready/);assert.equal(await mine.locator('[data-errors] li').count(),1);
 const one=page.waitForEvent('download');await mine.locator('[data-results] a').first().click();assert.equal((await one).suggestedFilename(),'holiday-output.wav');
 const all=page.waitForEvent('download');await mine.locator('[data-zip]').click();assert.equal((await all).suggestedFilename(),'workflow-results.zip');await shot('10-page-done');
 // Edit asks before it replaces unsaved work, and keeps it when the answer is no.
 await builder.click();await w.getByRole('button',{name:'new',exact:true}).click();if(await dialog.isVisible())await dialog.locator('[data-yes]').click();
 await add('gif');const unsaved=await titles();
 await nav.first().click();await mine.getByRole('button',{name:'edit'}).click();assert.equal(await title(),'workflow builder');await dialog.waitFor();assert.match(await dialog.locator('p').first().textContent(),/discard them to edit "voice notes"/);await shot('11-discard');
 await dialog.locator('[data-no]').click();assert.deepEqual(await titles(),unsaved);
 await nav.first().click();await mine.getByRole('button',{name:'edit'}).click();await dialog.locator('[data-yes]').click();await page.waitForFunction(()=>document.querySelector('.fx-name').value==='voice notes');
 // Unsaved edits to the same workflow survive a visit to its page.
 await node('extract audio').click({position:{x:80,y:20}});await w.locator('[data-field=format] select').selectOption('flac');await nav.first().click();
 assert.match(await mine.locator('.fx-step',{hasText:'extract audio'}).textContent(),/wav/);await mine.getByRole('button',{name:'edit'}).click();assert.ok(!await dialog.isVisible());assert.match(await node('extract audio').textContent(),/flac/);
 // Saving, renaming, copying and deleting update the sidebar at once.
 await w.getByRole('button',{name:'save',exact:true}).click();await page.waitForFunction(()=>document.querySelector('.fx-dirty').textContent==='saved');await nav.first().click();assert.match(await mine.locator('.fx-step',{hasText:'extract audio'}).textContent(),/flac/);
 await builder.click();await name.fill('sound <b>check</b>');await name.press('Enter');await w.locator('.fx-note',{hasText:'renamed'}).waitFor();assert.deepEqual(await names(),['sound <b>check</b>']);
 await w.getByRole('button',{name:'save a copy'}).click();await dialog.locator('input').fill('another');await dialog.locator('[data-yes]').click();await dialog.waitFor({state:'hidden'});assert.deepEqual(await names(),['another','sound <b>check</b>']);
 await w.getByRole('button',{name:'open',exact:true}).click();await menu.getByRole('button',{name:'delete another'}).click();await dialog.locator('[data-yes]').click();await dialog.waitFor({state:'hidden'});assert.deepEqual(await names(),['sound <b>check</b>']);await page.keyboard.press('Escape');
 // A run stays with its workflow while other pages are open, and after a reload.
 const chain=(...types)=>({nodes:['input',...types,'output'].map((type,i)=>({id:'n'+i,type,x:i*240,y:100,params:type==='codec'?{codec:'hevc'}:{}})),edges:[...types,'output'].map((_,i)=>({from:'n'+i,to:'n'+(i+1)}))});
 await store('slow one',chain('codec'));await store('broken',{nodes:chain('trim').nodes,edges:[]});await page.reload();
 const slow=page.locator('#workflow-list .nav-btn[title="slow one"]'),broken=page.locator('#workflow-list .nav-btn[title=broken]');
 await broken.click();assert.ok(await mine.locator('[data-run]').isDisabled());assert.match(await mine.locator('.fx-issues').textContent(),/trim video has nothing connected.*edit this workflow to fix it/);await page.waitForTimeout(500);await shot('12-broken');
 await slow.click();await pageFiles('long.mp4');await mine.locator('[data-run]:enabled').click();await page.locator('#workflow-list .nav-btn.busy[title="slow one"]').waitFor();
 await page.waitForFunction(()=>parseInt(document.querySelector('.fx-page:not([hidden]) .fx-step[data-state=running] .fx-run i')?.style.width)>0,null,{timeout:20000});await shot('13-page-running');
 await page.locator('#workflow-list .nav-btn[title^=sound]').click();assert.equal(await mine.locator('.fx-step[data-state]').count(),0);await pageFiles('beach.mp4');await mine.locator('[data-why]',{hasText:'"slow one" is still running'}).waitFor();assert.ok(await mine.locator('[data-run]').isDisabled());
 await builder.click();assert.equal(await w.locator('.fx-node[data-state]').count(),0);
 await w.getByRole('button',{name:'open',exact:true}).click();await menu.getByRole('button',{name:'delete slow one'}).click();await w.locator('.fx-note',{hasText:'is running'}).waitFor();
 await page.reload();await page.locator('#workflow-list .nav-btn.busy[title="slow one"]').click();await mine.locator('[data-cancel]').click();await pageRun();assert.match(await mine.locator('[data-why]').textContent(),/cancelled\. nothing was saved/);assert.equal(await page.locator('.nav-btn.busy').count(),0);
 // Long names, long lists, the collapsed sidebar and small screens.
 const long='every holiday clip we ever filmed, trimmed and turned into tiny sound files 2026';
 await store(long,chain('trim','extract'));for(let i=1;i<=12;i++)await store('batch '+String(i).padStart(2,'0'),chain('gif'));await page.reload();
 await page.setViewportSize({width:1440,height:900});await page.locator('.nav-more',{hasText:'show all 16'}).waitFor();assert.equal(await nav.count(),6);await page.locator('.nav-more').click();assert.equal(await nav.count(),16);
 await page.locator('#workflow-list .nav-btn[title^="every holiday"]').click();assert.equal(await title(),long);await page.waitForTimeout(500);await shot('14-many');
 const pill=await page.evaluate(()=>{const a=document.querySelector('.nav-pill').getBoundingClientRect(),b=document.querySelector('.nav-btn.active').getBoundingClientRect();return Math.abs(a.top-b.top);});assert.ok(pill<2,'highlight is off by '+pill);
 await page.locator('.nav-more').click();assert.equal(await nav.count(),7);await page.locator('#collapse').click();await page.waitForTimeout(500);await shot('15-collapsed');await page.locator('#collapse').click();
 for(const width of [1100,390]){await page.setViewportSize({width,height:844});await page.waitForTimeout(450);assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'workflow page overflows at '+width);await shot('16-page-'+width);}
 await page.locator('#menu').click();await page.waitForTimeout(450);await shot('17-phone-menu');
 assert.deepEqual(problems,[]);console.log('workflow browser qa passed');
}catch(e){await browser.contexts()[0]?.pages()[0]?.screenshot({path:join(shots,'failure.png')});console.error(problems);throw e;}
finally{await browser.close();const gone=once(child,'exit');child.kill();await gone;await rm(dir,{recursive:true,force:true,maxRetries:5,retryDelay:200}).catch(()=>{});}
