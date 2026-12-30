import {test} from 'node:test';
import assert from 'node:assert/strict';
import {socialLink,byteRange} from '../app/word-finder-social.mjs';

test('strict single-video TikTok, Instagram and Facebook validation',()=>{
 const links={
  'https://vm.tiktok.com/ZN8QgEojM/?tracking=drop':['tiktok','https://vm.tiktok.com/ZN8QgEojM/'],
  'https://www.tiktok.com/@studio/video/123456789?lang=en':['tiktok','https://www.tiktok.com/@studio/video/123456789'],
  'https://www.instagram.com/reels/DclA_123/?igsh=drop':['instagram','https://www.instagram.com/reel/DclA_123/'],
  'https://instagr.am/p/Abc012/':['instagram','https://www.instagram.com/p/Abc012/'],
  'https://www.instagram.com/studio/reel/Abc012/':['instagram','https://www.instagram.com/reel/Abc012/'],
  'https://fb.watch/abc012/?mibextid=discard':['facebook','https://fb.watch/abc012/'],
  'https://www.facebook.com/watch/?v=123456&ref=drop':['facebook','https://www.facebook.com/watch/?v=123456'],
  'https://www.facebook.com/studio/videos/123456/':['facebook','https://www.facebook.com/studio/videos/123456/'],
 };
 for(const [input,[platform,url]] of Object.entries(links))assert.deepEqual(socialLink(input),{platform,url});
 for(const input of [
 'http://www.tiktok.com/@profile/video/123',
 'https://user@www.instagram.com/p/cats/',
 'https://www.instagram.com.evil.example/reel/dog/',
 'https://www.instagram.com:444/reel/dog/',
 'https://www.instagram.com/stories/person/123',
 'https://www.tiktok.com/@profile',
 'https://www.facebook.com/studio/videos/',
 'https://www.facebook.com/watch/',
 'https://www.facebook.com/watch/?v=https%3A%2F%2Fexample.com',
 'https://www.facebook.com/l.php?u=https://example.com',
 'https://vm.tiktok.com/path/file',
 ])assert.equal(socialLink(input),null,input);
});
test('byte ranges seek safely without returning out-of-bounds bytes',()=>{
 assert.deepEqual(byteRange(undefined,10),{start:0,end:9,status:200});
 assert.deepEqual(byteRange('bytes=3-',10),{start:3,end:9,status:206});
 assert.deepEqual(byteRange('bytes=3-20',10),{start:3,end:9,status:206});
 assert.deepEqual(byteRange('bytes=-4',10),{start:6,end:9,status:206});
 for(const r of ['bytes=10-20','bytes=6-3','bytes=-0','bytes=0-1,4-7','bytes=-'])assert.equal(byteRange(r,10),null,r);
});
import http from 'node:http';
import {mkdtemp,readFile,rm,writeFile,mkdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createSocialFinder,createTranscriptCache} from '../app/word-finder-social.mjs';

test('caches a social transcript and seekable preview across restarts without stored clip source',async()=>{
 const root=await mkdtemp(join(tmpdir(),'converter-social-fixture-'));
 let server;
 const cacheRoot=join(root,'cache');
 let downloads=0,transcriptions=0;
 const sourceBytes=Buffer.from('fixture source file');
 const audioBytes=Buffer.from('fixture audio file generated from input');
 const fixture={
  cacheRoot,temporaryRoot:root,
  download:async(link,dir)=>{
   downloads++;
   const raw=join(dir,'tracked-input.mp4'),audio=join(dir,'preview.mp3');
   await writeFile(raw,sourceBytes);
   await writeFile(audio,audioBytes);
   return {id:'public-video',title:'Speech sample',raw,audio};
  },
  transcribe:async raw=>{
   transcriptions++;
   assert.deepEqual(await readFile(raw),sourceBytes);
   return {words:[{text:'Speech',ms:123,end:230}]};
  }
 };
 try{
  const link=socialLink('https://www.facebook.com/reel/12345/');
  const initial=await createSocialFinder(fixture).lookup(link,new AbortController().signal);
  assert.equal(downloads,1);
  assert.equal(transcriptions,1);
  const reopened=createSocialFinder(fixture);
  const r=await reopened.lookup(link,new AbortController().signal);
  assert.equal(r.platform,'facebook');
  assert.equal(r.id,'public-video');
  assert.equal(r.title,'Speech sample');
  assert.equal(r.url,link.url);
  assert.deepEqual(r.words,initial.words);
  assert.notEqual(r.previewUrl,initial.previewUrl);
  assert.equal(downloads,1);
  assert.equal(transcriptions,1);
  server=http.createServer(async(req,res)=>{
   if(!await reopened.media(req,res)){res.writeHead(404);res.end();}
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const origin='http://127.0.0.1:'+server.address().port;
  const full=await fetch(origin+r.previewUrl);
  assert.equal(full.headers.get('content-type'),'audio/mpeg');
  assert.deepEqual(Buffer.from(await full.arrayBuffer()),audioBytes);
  const range=await fetch(origin+r.previewUrl,{headers:{Range:'bytes=3-9'}});
  assert.equal(range.status,206);
  assert.equal(range.headers.get('content-range'),'bytes 3-9/'+audioBytes.length);
  assert.deepEqual(Buffer.from(await range.arrayBuffer()),audioBytes.subarray(3,10));
  assert.equal((await fetch(origin+initial.previewUrl)).status,404);
  assert.equal((await fetch(origin+r.previewUrl,{headers:{Range:'bytes=999999-'}})).status,416);
  await rm(join(cacheRoot,'audio'),{recursive:true,force:true});
  // Clearing old preview audio can re-fetch the clip but not transcribe it again.
  const recached=await reopened.lookup(link,new AbortController().signal);
  assert.equal(downloads,2);
  assert.equal(transcriptions,1);
  assert.ok(recached.previewUrl);
  await rm(join(cacheRoot,'audio'),{recursive:true,force:true});
  const offline=createSocialFinder({...fixture,download:async()=>{throw Error('offline');}});
  assert.equal((await offline.lookup(link,new AbortController().signal)).previewUrl,null);
 } finally {
  if(server)await new Promise(resolve=>{server.close(resolve);server.closeAllConnections();});
  await rm(root,{recursive:true,force:true});
 }
});

test('preserves the YouTube caption response across server lifecycles without a media preview',async()=>{
 const root=await mkdtemp(join(tmpdir(),'converter-youtube-cache-fixture-'));
 try{
  const result={id:'aqz-KE-bpKQ',source:'captions',words:[{text:'fixture',ms:123}]};
  await createTranscriptCache('youtube-transcripts-v1',root).set(result.id,result);
  const reopened=createTranscriptCache('youtube-transcripts-v1',root);
  assert.deepEqual(await reopened.get(result.id),result);
  assert.equal(await reopened.get('missing'),null);
 }finally{await rm(root,{recursive:true,force:true});}
});
