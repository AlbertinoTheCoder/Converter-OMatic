import {test} from 'node:test';
import assert from 'node:assert/strict';
import {groupWords,indexWords,phraseMatches,transcriptMatches} from '../app/word-finder-core.mjs';
const a=[['you',20],['Under',40],['but',120],['music',150],['U',180],['day',200]].map(([text,ms])=>({text,ms}));
test('partial matching finds letters anywhere, in timestamp order, while exact remains the default',()=>{
 assert.deepEqual(groupWords('U',indexWords(a))[0].matches.map(w=>w.text),['U']);
 assert.deepEqual(groupWords('U',indexWords(a),true)[0].matches.map(w=>w.text),['you','Under','but','music','U']);
 assert.deepEqual(groupWords('UNDER',a)[0].matches.map(w=>w.text),['Under']);
 assert.deepEqual(groupWords('u U',a,true).map(g=>g.matches.length),[5,5]);
});
test('partial phrase terms stay contiguous and transcript matching uses the same rules',()=>{
 assert.equal(phraseMatches('U d',[{words:a}]).length,0);
 assert.deepEqual(phraseMatches('U da',[{words:a}],true).map(w=>w.ms),[180]);
 const select=transcriptMatches('U d',true);
 assert.equal(select('♫ music!'),true);assert.equal(select('You'),true);
 assert.equal(select('cat'),false);assert.equal(transcriptMatches('Music')('Some music!'),true);
 assert.equal(transcriptMatches('U')('but'),false);
});
