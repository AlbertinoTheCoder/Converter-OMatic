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
 assert.equal(await page.locator('#title').textContent(),'workflow builder');await page.waitForTimeout(300);await shot('1-empty');
 assert.ok(await w.locator('[data-run]').isDisabled());

 // Clicking tools builds a connected chain between input and result.
 await add('trim');await add('extract');assert.equal(await wires(),3);
 // Drag a tool from the list onto the line between two nodes.
 await page.waitForTimeout(450);
 const p=await mid(node('trim video').locator('.out')),q=await mid(node('extract audio').locator('.in'));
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
 assert.deepEqual(problems,[]);console.log('workflow browser qa passed');
}catch(e){await browser.contexts()[0]?.pages()[0]?.screenshot({path:join(shots,'failure.png')});console.error(problems);throw e;}
finally{await browser.close();const gone=once(child,'exit');child.kill();await gone;await rm(dir,{recursive:true,force:true,maxRetries:5,retryDelay:200}).catch(()=>{});}
