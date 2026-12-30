const hosts = new Set(['youtube.com','www.youtube.com','m.youtube.com','youtu.be']);
const validId = /^[A-Za-z0-9_-]{11}$/;
export function videoId(value) {
  try {
    const url = new URL(value.trim());
    if (url.protocol !== 'https:' || !hosts.has(url.hostname) || url.username || url.password || url.port) return null;
    const match = url.hostname === 'youtu.be' ? /^\/([^/]+)\/?$/.exec(url.pathname) :
      /^\/(?:shorts|live|embed)\/([^/]+)\/?$/.exec(url.pathname);
    const id = match?.[1] ?? (url.hostname !== 'youtu.be' && url.pathname === '/watch' ? url.searchParams.get('v') : '');
    return validId.test(id || '') ? id : null;
  } catch { return null; }
}
export function tokenize(value) {
  return String(value).normalize('NFC').match(/[\p{L}\p{N}][\p{L}\p{M}\p{N}]*(?:['’][\p{L}\p{M}\p{N}]+)*/gu) ?? [];
}
const key = (word) => word.replaceAll('’',"'").toLowerCase();
export function captionWords(data) {
  const words = new Map();
  let unaligned = 0, explicit = 0;
  if (!Array.isArray(data?.events)) return [];
  for (const event of data.events) {
    if (!Number.isSafeInteger(event?.tStartMs) || event.tStartMs < 0 || !Array.isArray(event.segs)) continue;
    let first = true;
    for (const seg of event.segs) {
      // Ignore non-dialogue cue labels (e.g. [Music]) rather than indexing them as spoken words.
      const tokens = tokenize(String(seg?.utf8 ?? '').replace(/\[[^\]\n]*\]/g, ''));
      if (!tokens.length) continue;
      const timed = Number.isSafeInteger(seg.tOffsetMs) && seg.tOffsetMs >= 0;
      if (tokens.length !== 1 || (!timed && !first)) unaligned += tokens.length;
      else {
        const ms = event.tStartMs + (timed ? seg.tOffsetMs : 0);
        const text = tokens[0];
        explicit += Number(timed && seg.tOffsetMs > 0);
        words.set(ms + ':' + key(text), {text, ms});
      }
      first = false;
    }
  }
  // Reject phrase-level tracks and partially aligned tracks rather than invent times.
  if (!explicit || unaligned) return [];
  return [...words.values()].sort((a,b) => a.ms - b.ms);
}
export function indexWords(words) {
  const index = new Map();
  for (const occurrence of words) {
    const tokens = tokenize(occurrence.text);
    if (tokens.length !== 1) continue;
    const word = key(tokens[0]);
    if (!index.has(word)) index.set(word, []);
    index.get(word).push(occurrence);
  }
  return index;
}
export function groupWords(query, words, partial=false) {
  const index = words instanceof Map ? words : indexWords(words);
  return tokenize(query).map(text=>{
    const term=key(text);
    if(!partial)return {text,matches:index.get(term) ?? []};
    const matches=new Set();
    for(const [word,occurrences] of index)if(word.includes(term)){
      for(const occurrence of occurrences)matches.add(occurrence);
    }
    return {text,matches:[...matches].sort((a,b)=>a.ms-b.ms)};
  });
}
export function transcriptMatches(query,partial=false){
  const wanted=new Set(tokenize(query).map(key));
  return text=>wanted.size>0&&tokenize(text).some(token=>{
    const word=key(token);
    return partial?[...wanted].some(term=>word.includes(term)):wanted.has(word);
  });
}
export function formatTime(ms) {
  const seconds = Math.floor(ms / 1000);
  const pad = (n,l=2) => String(n).padStart(l,'0');
  return (seconds >= 3600 ? pad(Math.floor(seconds/3600))+':' : '') +
    pad(Math.floor(seconds/60)%60)+':'+pad(seconds%60)+'.'+pad(ms%1000,3);
}

export function phraseMatches(query, clips, partial=false) {
  const pattern = tokenize(query).map(key);
  if (pattern.length < 2) return [];
  const matches = [];
  for (const clip of clips) {
    // Stay within a single source and do not join speech across a long pause.
    const words = clip.words.flatMap(occurrence =>
      tokenize(occurrence.text).map(text=>({word:key(text),occurrence})));
    for (let i=0; i<=words.length-pattern.length; i++) {
      if (!pattern.every((word,j)=>{
        const cur=words[i+j], prev=j && words[i+j-1].occurrence;
        return (partial ? cur.word.includes(word) : cur.word===word) && (!prev || cur.occurrence.ms-(prev.end ?? prev.ms)<=1500);
      })) continue;
      matches.push({...words[i].occurrence,clip});
    }
  }
  return matches;
}
