import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn,execFileSync} from 'node:child_process';
import {mkdtemp,readFile,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
import {createServer} from 'node:net';

const fixture=async(t)=>{
  const dir=await mkdtemp(join(tmpdir(),'converter-codec-test-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const probe=createServer();probe.listen(0,'127.0.0.1');await once(probe,'listening');
  const port=probe.address().port;await new Promise(r=>probe.close(r));
  const child=spawn(process.execPath,['app/server.mjs'],{env:{...process.env,CONVERTER_QA_PORT:String(port),CONVERTER_DATA_DIR:dir},windowsHide:true,stdio:['ignore','pipe','inherit']});
  const exit=once(child,'exit');t.after(async()=>{child.kill();await exit;});
  await once(child.stdout,'data');
  const origin='http://127.0.0.1:'+port;
  const post=async(path,body,headers={})=>fetch(origin+path,{method:'POST',headers:{origin,'x-converter':'1',...headers},body});
  const source=join(dir,'input.mp4');
  execFileSync('ffmpeg',['-hide_banner','-v','error','-f','lavfi','-i','testsrc2=size=128x72:rate=30','-f','lavfi','-i','sine=frequency=440','-t','1','-c:v','libx265','-preset','ultrafast','-c:a','aac',source],{stdio:['ignore','ignore','pipe']});
  const page=await(await fetch(origin)).text();
  const file=await readFile(source);
  const ffprobe=p=>JSON.parse(execFileSync('ffprobe',['-v','error','-show_streams','-of','json',p],{encoding:'utf8'})).streams;
  assert.equal(ffprobe(source)[0].codec_name,'hevc');
  const upload=await post('/api/jobs',file,{'x-filename':'input.mp4'});
  assert.equal(upload.status,201);
  const job=await upload.json();
  return {dir,origin,post,job,ffprobe,page,run:async codec=>{
    const route='/api/jobs/'+job.id;
    const run=await post(route+'/run',JSON.stringify({mode:'codec',codec}),{'content-type':'application/json'});assert.equal(run.status,202);
    for(let i=0;i<200;i++){
      const state=await(await fetch(origin+route)).json();
      if(state.state==='done'){
        assert.equal(state.progress,100);
        const output=join(dir,state.outputName);
        await writeFile(output,Buffer.from(await(await fetch(origin+route+'/file')).arrayBuffer()));
        execFileSync('ffmpeg',['-v','error','-xerror','-i',output,'-f','null','-']);
        return {streams:ffprobe(output),name:state.outputName};
      }
      if(state.state==='error')throw new Error(state.error);
      await new Promise(r=>setTimeout(r,100));
    }
    throw new Error('conversion timed out');
  }};
};
test('codec converter outputs real, decodable video with the selected codec and audio',async t=>{
  const f=await fixture(t);assert.equal(f.job.videoCodec,'hevc');
  assert.match(f.page,/data-tool="codec"/);
  for(const [codec,audio,ext] of [['h264','aac','mp4'],['hevc','aac','mp4'],['vp9','opus','webm']]){
    const {streams,name}=await f.run(codec);
    assert.deepEqual(streams.map(s=>s.codec_name),[codec,audio]);
    assert.match(name,new RegExp('-'+codec+'\\.'+ext+'$'));
    assert.equal(streams[0].avg_frame_rate,'30/1');assert.equal(streams[0].width,128);assert.equal(streams[0].height,72);
    assert.equal(streams[0].pix_fmt,'yuv420p');
  }
  await assert.rejects(f.run('invalid'),/choose a supported codec/);
});
