import {spawn,execFile} from 'node:child_process';
import assert from 'node:assert/strict';
import {promisify} from 'node:util';
import {mkdtemp,readFile,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {setTimeout as wait} from 'node:timers/promises';
const p=resolve(process.argv[2]),external=resolve(process.argv[3]),temp=await mkdtemp(join(tmpdir(),'converter-official-download-'));
const exec=promisify(execFile),win=process.env.SystemRoot||'C:\\Windows',port=8854,base='http://127.0.0.1:'+port,app=join(temp,'app'),nodeDir=join(temp,'node'),ff=join(temp,'ff');
const manifest=JSON.parse(await readFile(join(p,'manifest.json'),'utf8'));
const c=id=>manifest.components.find(x=>x.id===id);
const unpack=async (file,to)=>exec(join(win,'System32','tar.exe'),['-xf',file,'-C',to],{windowsHide:true,timeout:60000});
const {mkdir}=await import('node:fs/promises');
let child;
try{
 await Promise.all([app,nodeDir,ff].map(dir=>mkdir(dir)));
 await Promise.all([unpack(join(p,c('app').asset),app),unpack(join(p,c('node').asset),nodeDir),unpack(join(external,c('ffmpeg').asset),ff)]);
 const ffbin=join(ff,c('ffmpeg').entry),node=join(nodeDir,c('node').entry),yt=join(external,c('ytdlp').asset);
 const env={...process.env,PATH:[nodeDir,ffbin,join(win,'System32'),win].join(';'),CONVERTER_QA_PORT:String(port),CONVERTER_YTDLP:yt};
 child=spawn(node,['server.mjs'],{windowsHide:true,env,cwd:app,stdio:'ignore'});
 for(let i=0;i<70;i++){try{if((await fetch(base+'/health')).ok)break;}catch{}if(i===69)throw Error('portable backend did not start');await wait(100);}
 const sig=AbortSignal.timeout(240000);
 const headers={Origin:base,'X-Converter':'1','X-Format':'mp4','X-Resolution':'360','X-Fps':'30'};
 const source='https://www.youtube.com/watch?v=YE7VzlLtp-4';
 const r=await fetch(base+'/video',{method:'POST',headers,body:source,signal:sig});
 if(!r.ok)throw Error('licensed YouTube MP4 request: '+r.status+' '+await r.text());
 const output=join(temp,'bunny-private-test.mp4');await writeFile(output,Buffer.from(await r.arrayBuffer()));
 const {stdout}=await exec(join(ffbin,'ffprobe.exe'),['-v','error','-select_streams','v:0','-show_entries','stream=codec_name,width,height,avg_frame_rate','-of','json',output],{windowsHide:true,timeout:15000});
 const video=JSON.parse(stdout).streams[0];assert.ok(video.width>0&&video.height>0&&Math.min(video.width,video.height)<=360);
 console.log('actual packaged downloader saved a playable CC BY video: '+JSON.stringify(video)+' (Blender Foundation, Big Buck Bunny)');
}finally{child?.kill();await rm(temp,{recursive:true,force:true,maxRetries:5,retryDelay:500}).catch(()=>{});}
