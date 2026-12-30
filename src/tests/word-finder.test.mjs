import {test} from 'node:test';
import assert from 'node:assert/strict';
import {videoId, captionWords, tokenize, groupWords, formatTime} from '../app/word-finder-core.mjs';
test('accepts only canonical YouTube video routes',()=>{
  const id='aqz-KE-bpKQ';
  for(const url of ['https://youtu.be/'+id+'?t=4','https://www.youtube.com/watch?v='+id+'&list=x','https://m.youtube.com/shorts/'+id]) assert.equal(videoId(url),id);
  for(const url of ['https://youtube.com.evil.test/watch?v='+id,'https://evil@youtube.com/watch?v='+id,'https://youtu.be/'+id+'/extra','http://youtu.be/'+id,'https://youtube.com/playlist?v='+id]) assert.equal(videoId(url),null);
});
test('preserves independent timestamps and rolling-caption deduplication',()=>{
 const line={tStartMs:1000,segs:[{utf8:'I '},{utf8:'like ',tOffsetMs:180},{utf8:'dogs',tOffsetMs:470}]};
 const words=captionWords({events:[line,line,{tStartMs:1800,segs:[{utf8:'dogs ',tOffsetMs:0},{utf8:'dogs',tOffsetMs:120}]}]});
 assert.deepEqual(words.map(w=>[w.text,w.ms]),[['I',1000],['like',1180],['dogs',1470],['dogs',1800],['dogs',1920]]);
});
test('does not present phrase timings or malformed data as word timings',()=>{
 const event={tStartMs:200,segs:[{utf8:'I like dogs'}]};
 assert.deepEqual(captionWords({events:[event]}),[]);
 assert.deepEqual(captionWords({events:[{tStartMs:1,segs:[{utf8:'some '},{utf8:'times'}]}]}),[]);
});
test('groups each input word independently, case-insensitively and Unicode-aware',()=>{
 const result=groupWords("I LIKe i, dogs! L’AMORE",[{text:'Like',ms:200},{text:'i',ms:300},{text:"l'amore",ms:500},{text:'dogship',ms:600}]);
 assert.deepEqual(result.map(e=>[e.text,e.matches.length]),[['I',1],['LIKe',1],['i',1],['dogs',0],['L’AMORE',1]]);
 assert.deepEqual(tokenize('città è'),['città','è']);
 assert.equal(formatTime(3723012),'01:02:03.012');
});
