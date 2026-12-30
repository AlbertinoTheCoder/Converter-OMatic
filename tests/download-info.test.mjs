import test from 'node:test';
import assert from 'node:assert/strict';
import {parseResolution,parseDownloadFps,videoArgs,parseProgress} from '../app/download-info.mjs';
test('four validated quality presets with a compatible 1080p default',()=>{
 assert.equal(parseResolution(),1080);
 for(const q of [360,480,720,1080]){assert.equal(parseResolution(String(q)),q);assert.ok(videoArgs(q).includes('res:'+q+',fps:60,vcodec:h264,acodec:aac'));}
 for(const q of ['1440','720.0','720,1080',''])assert.equal(parseResolution(q),null);
});
test('frame rate options cap real source FPS',()=>{
 assert.equal(parseDownloadFps(),60);
 for (const fps of [24,30,60]) {
  assert.equal(parseDownloadFps(String(fps)),fps);
  assert.match(videoArgs(720,fps)[1],new RegExp('fps<='+fps+']'));
  assert.ok(videoArgs(720,fps).includes('res:720,fps:'+fps+',vcodec:h264,acodec:aac'));
 }
 for (const invalid of ['240','0','30.1','30,60','']) assert.equal(parseDownloadFps(invalid),null);
});
test('speed, ETA and percentage come from the downloader',()=>{
 const p=parseProgress('DL|avc1|500000|1000000|NA|downloading|100000|5');
 assert.equal(p.speed,100000);assert.equal(p.eta,5);assert.equal(p.percentage,50);
 assert.equal(parseProgress('DL|none|600|NA|NA|downloading|10|NA').eta,null);
 assert.equal(parseProgress('DL|none|600|NA|1000|downloading|100|NA').eta,4);
 assert.equal(parseProgress('DL|avc1|100|100|NA|finished|10|0').speed,null);
});