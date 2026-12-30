import {test} from 'node:test';
import assert from 'node:assert/strict';
import {groupWords, phraseMatches} from '../app/word-finder-core.mjs';

test('groups repeated words across clips with independent timestamps',()=>{
 const clips=[{id:'one',name:'one.wav',words:[{text:'Yes!',ms:100}]},{id:'two',name:'two.mp4',words:[{text:'YES',ms:200}]}];
 assert.deepEqual(groupWords('yes YES missing',clips.flatMap(c=>c.words.map(w=>({...w,clip:c})))).map(g=>g.matches.map(w=>[w.clip.id,w.ms])),[[['one',100],['two',200]],[['one',100],['two',200]],[]]);
});
test('matches contiguous phrases without crossing clips, long gaps, or intervening words',()=>{
 const src=(seq)=>seq.map(([text,ms])=>({text,ms,end:ms+200}));
 const sources=[
  {id:'a',words:src([['I',0],['LIKE',200],['Dogs.',400],['I',2500],['like',2700],['really',3000],['dogs',3300],['I',4000],['like',4200],['dogs',6400]])},
  {id:'b',words:src([['i',0],['like',200],['dogs',420]])},
  {id:'c',words:src([['i',0],['like',200]])},
  {id:'d',words:src([['dogs',400]])}
 ];
 assert.deepEqual(phraseMatches('I like dogs!', sources).map(w=>[w.clip.id,w.ms]),[['a',0],['b',0]]);
});
