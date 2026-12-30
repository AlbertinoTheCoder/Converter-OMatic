import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {existsSync} from 'node:fs';
import {mkdtemp, readdir, readFile, rm, stat} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {videoId, captionWords} from './word-finder-core.mjs';
import {createSocialFinder,createTranscriptCache,socialLink} from './word-finder-social.mjs';
const social=createSocialFinder();
const savedYoutube=createTranscriptCache('youtube-transcripts-v1');

const run = promisify(execFile);
const tool = process.env.CONVERTER_YTDLP || fileURLToPath(new URL('./yt-dlp.exe', import.meta.url));
const python = process.env.CONVERTER_PYTHON || fileURLToPath(new URL('./.word-finder-venv/Scripts/python.exe', import.meta.url));
const script = fileURLToPath(new URL('./word-finder-transcribe.py', import.meta.url));
const common = ['--ignore-config','--no-playlist','--no-warnings','--js-runtimes','node','--socket-timeout','15','--retries','1','--no-cache-dir'];
const recent = new Map();
let busy = false;
export const wordFinderBusy = () => busy;
function json(res, code, data) {
  if (res.destroyed) return;
  res.writeHead(code, {'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});
  res.end(JSON.stringify(data));
}
async function transcript(id, signal) {
  const url = 'https://www.youtube.com/watch?v=' + id;
  const dir = await mkdtemp(join(tmpdir(), 'converter-words-'));
  const opts = {signal,cwd:dir, windowsHide:true, timeout:60_000, maxBuffer:2*1024*1024};
  try {
    try {
      await run(tool, [...common,'--skip-download','--write-auto-subs','--write-subs','--sub-langs','.*-orig','--sub-format','json3','-o','source.%(ext)s','--',url], opts);
      for (const name of (await readdir(dir)).filter(n=>n.endsWith('.json3'))) {
        const path = join(dir,name);
        if ((await stat(path)).size > 16*1024*1024) continue;
        const words = captionWords(JSON.parse(await readFile(path,'utf8')));
        if (words.length) return {id, source:'captions', words};
      }
    } catch { if(signal.aborted)throw signal.reason; /* Never guess offsets. */ }
    if (!existsSync(python)) throw new Error('YouTube did not provide word-timed captions, and local transcription is not installed.');
    try {
      await run(tool,[...common,'-f','bestaudio/best','--match-filter','duration <= 3600 & !is_live','--max-filesize','256M','-o','audio.%(ext)s','--',url],
        {...opts,timeout:240_000});
    } catch {
      throw new Error('YouTube did not make this video’s captions or audio available. Try a public video without sign-in restrictions.');
    }
    const audio = (await readdir(dir)).find(name=>/^audio\.(?:m4a|webm|mp4|opus|ogg|mp3|wav|mkv)$/i.test(name));
    if (!audio) throw new Error('No usable captions or audio. For local transcription, use a public video up to 60 minutes and 256 MB of audio.');
    let words;
    try {
      const result = await run(python,[script, join(dir,audio)], {...opts,timeout:20*60_000,maxBuffer:16*1024*1024});
      words = JSON.parse(result.stdout);
    } catch {
      throw new Error('Local transcription could not finish. Check that the speech model is installed, or try a shorter public video.');
    }
    if (!Array.isArray(words) || !words.length) throw new Error('No intelligible speech with word timestamps was found.');
    return {id, source:'local', words};
  } finally { await rm(dir,{recursive:true,force:true,maxRetries:5,retryDelay:200}).catch(()=>{}); }
}
export async function wordFinder(req, res, origin) {
  if (await social.media(req,res)) return true;
  if (req.method !== 'POST' || req.url !== '/api/word-finder') return false;
  if (req.headers.origin !== origin || req.headers['x-converter'] !== '1') {
    json(res,403,{error:'Open Word Finder in Converter O’Matic.'}); return true;
  }
  let body = '', bytes = 0;
  try {
    for await (const chunk of req) {
      bytes += chunk.length;
      if (bytes <= 2048) body += chunk.toString();
    }
  } catch { return true; }
  if (bytes > 2048) { json(res,413,{error:'This link is too long.'}); return true; }
  const id = videoId(body);
  const other=id?null:socialLink(body);
  if (!id&&!other) { json(res,400,{error:'Paste a public video link from YouTube, TikTok, Instagram or Facebook.'}); return true; }
  if (recent.has(id)) { json(res,200,recent.get(id)); return true; }
  if(id){
    const saved=await savedYoutube.get(id);
    if(saved?.id===id&&['captions','local'].includes(saved.source)){
      json(res,200,saved);
      return true;
    }
  }
  if (busy) { json(res,429,{error:'A transcript is already being loaded. Try again when it finishes.'}); return true; }
  busy = true;
  const controller = new AbortController();
  const close = () => controller.abort();
  res.once('close', close);
  try {
    if(other){
      json(res,200,await social.lookup(other,controller.signal));
      return true;
    }
    const result = await transcript(id, controller.signal);
    recent.set(id,result);
    if(!controller.signal.aborted)await savedYoutube.set(id,result);
    if (recent.size > 6) recent.delete(recent.keys().next().value);
    json(res,200,result);
  } catch (error) {
    json(res,422,{error:error?.message || 'Transcript unavailable.'});
  } finally { res.removeListener('close',close); busy = false; }
  return true;
}

