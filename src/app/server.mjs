import {archiveOutput,busyRelease,distribution,installed,version} from './release-support.mjs';
import {pixelWebp,busyPixel} from './pixel-webp.mjs';
import { parseResolution, parseDownloadFps, videoArgs, parseProgress } from './download-info.mjs';
import { getSettings, saveOutput } from './hardware.mjs';
import { toolbox, activeJobs } from './toolbox.mjs';
import {workflows,workflowBusy} from './workflow-server.mjs';
import http from 'node:http';
import {localWordFinder,localWordsBusy} from './word-finder-local.mjs';
import {wordFinder,wordFinderBusy} from './word-finder.mjs';
import {phoneInfo,startPhoneGateway} from './phone-access.mjs';
import fs from 'node:fs';
import { mkdtemp, readdir, rm, stat } from 'node:fs/promises';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { pipeline } from 'node:stream/promises';
import { Transform } from 'node:stream';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const run = promisify(execFile);
const tool = process.env.CONVERTER_YTDLP || fileURLToPath(new URL('./yt-dlp.exe', import.meta.url));
const phoneMode = process.argv.includes('--phone');
const port = Number(process.env.CONVERTER_PORT || process.env.CONVERTER_QA_PORT) || (phoneMode ? 8790 : process.argv.includes('--desktop-next') ? 8787 : 8788);
const origin = 'http://127.0.0.1:' + port;
const sites = new Set([
  'youtube.com', 'www.youtube.com', 'm.youtube.com', 'youtu.be',
  'tiktok.com', 'www.tiktok.com', 'm.tiktok.com', 'vm.tiktok.com', 'vt.tiktok.com',
  'facebook.com', 'www.facebook.com', 'm.facebook.com', 'web.facebook.com', 'mbasic.facebook.com',
  'fb.com', 'www.fb.com', 'm.fb.com', 'fb.watch', 'www.fb.watch',
  'instagram.com', 'www.instagram.com', 'm.instagram.com', 'instagr.am', 'www.instagr.am',
  'twitter.com', 'www.twitter.com', 'mobile.twitter.com', 'm.twitter.com',
  'x.com', 'www.x.com', 'mobile.x.com'
]);
const page = fs.readFileSync(new URL('./index.html', import.meta.url));
const tabIcon = fs.readFileSync(new URL('./tab-icon-v2.png', import.meta.url));
const favicon = fs.readFileSync(new URL('./converter.ico', import.meta.url));
const pixelScripts = new Map([["/pixel/ui.mjs","pixel-ui.mjs"],["/pixel/core.mjs","pixel-core.mjs"],["/pixel/worker.js","pixel-worker.js"],["/pixel/pako.js","pixel-pako.js"],["/pixel/upng.js","pixel-upng.js"],["/pixel/omggif.js","pixel-omggif.js"],["/pixel/xbr.mjs","pixel-xbr-source.txt"],["/pixel/cleanedge.glsl","pixel-cleanedge.glsl"],["/sheet/ui.mjs","sheet-ui.mjs"],["/sheet/core.mjs","sheet-core.mjs"],["/sheet/worker.js","sheet-worker.js"]].map(([route,file])=>[route, fs.readFileSync(new URL(file,import.meta.url))]));
const wordScripts = new Map([
  ['/code-translator-core.mjs', fs.readFileSync(new URL('./code-translator-core.mjs', import.meta.url))],
  ['/code-translator-ui.mjs', fs.readFileSync(new URL('./code-translator-ui.mjs', import.meta.url))],
  ['/release-ui.mjs', fs.readFileSync(new URL('./release-ui.mjs',import.meta.url))],
  ['/media-tools-ui.mjs',fs.readFileSync(new URL('./media-tools-ui.mjs',import.meta.url))],
  ['/workflow-core.mjs', fs.readFileSync(new URL('./workflow-core.mjs',import.meta.url))],
  ['/workflow-ui.mjs', fs.readFileSync(new URL('./workflow-ui.mjs',import.meta.url))],
  ['/word-finder/core.mjs', fs.readFileSync(new URL('./word-finder-core.mjs',import.meta.url))],
  ['/word-finder/ui.mjs', fs.readFileSync(new URL('./word-finder-ui.mjs',import.meta.url))]
]);

const tikTokProfile = !phoneMode && process.platform === 'win32' && process.env.CONVERTER_DATA_DIR
  ? join(process.env.CONVERTER_DATA_DIR, 'TikTokBrowser') : null;
function openTikTokSignIn() {
  const bases = [process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.LOCALAPPDATA];
  const chrome = bases.filter(Boolean).map(base => join(base, 'Google', 'Chrome', 'Application', 'chrome.exe'))
    .find(file => fs.existsSync(file));
  if (!chrome) return Promise.resolve(false);
  return new Promise((resolve, reject) => {
    const child = spawn(chrome, ['--user-data-dir=' + tikTokProfile, '--disable-sync','--disable-extensions',
      '--no-default-browser-check','--no-first-run','--app=https://www.tiktok.com/login'],
      {detached:true, stdio:'ignore'});
    child.once('error', reject);
    child.once('spawn', () => { child.unref(); resolve(true); });
  });
}

const maxBytes = 2 * 1024 ** 3;
const downloadProgress = new Map();
const options = { timeout: 600_000, windowsHide: true };

function reply(res, code, message) {
  res.writeHead(code, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end(message);
}



function runDownloader(args, signal, progress) {
  return new Promise((resolve, reject) => {
    const child = spawn(tool, args, {windowsHide:true});
    let stdout = '';
    let stderr = '';
    let pending = '';
    let timedOut = false;
    const terminate = () => {
      if (process.platform !== 'win32' || !child.pid) {
        child.kill();
        return;
      }
      const killer = spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], {windowsHide:true, stdio:'ignore'});
      killer.on('error', () => child.kill());
      killer.on('close', code => { if (code !== 0) child.kill(); });
    };
    const timeout = setTimeout(() => { timedOut = true; terminate(); }, options.timeout);
    const abort = () => terminate();
    if (signal.aborted) abort();
    else signal.addEventListener('abort', abort, {once:true});
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', chunk => {
      stdout = (stdout + chunk).slice(-32768);
      pending += chunk;
      const lines = pending.split(/[\r\n]+/);
      pending = lines.pop().slice(-8192);
      for (const line of lines) {
        const update = parseProgress(line);
        if (update) Object.assign(progress, update);
      }
    });
    child.stderr.on('data', chunk => { stderr = (stderr + chunk).slice(-32768); });
    child.on('error', error => {
      clearTimeout(timeout);
      signal.removeEventListener('abort', abort);
      reject(error);
    });
    child.on('close', code => {
      clearTimeout(timeout);
      signal.removeEventListener('abort', abort);
      if (code === 0 && !signal.aborted && !timedOut) return resolve({stdout, stderr});
      const error = new Error(signal.aborted ? 'download cancelled' : timedOut ? 'download timed out' : 'video download failed');
      error.stderr = stderr;
      reject(error);
    });
  });
}

let busy = false, draining=false;
const isIdle=()=>!busy&&!wordFinderBusy()&&!localWordsBusy()&&!activeJobs()&&!workflowBusy()&&!busyPixel()&&!busyRelease();
const clients = new Map();
let lastActivity = Date.now() + 110_000;
const server = http.createServer(async (req, res) => {
  if (req.headers.host !== '127.0.0.1:' + port) return reply(res, 403, 'open the local site on 127.0.0.1');
  if (phoneMode && req.method === 'GET' && req.url === '/pairing') {
    const info = phoneInfo();
    const status = info.state === 'ready' ? 'Ready on home Wi-Fi' : 'Unavailable on this network';
    const content = info.state === 'ready' ? '<p>Open <strong>'+info.address+'</strong> on your phone.</p><p>Pairing code: <strong>'+info.code+'</strong></p>' : '<p>Check that the PC is connected to its home Ethernet network.</p>';
    res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Content-Security-Policy':"frame-ancestors 'none'"});
    return res.end('<!doctype html><meta charset="utf-8"><title>Converter O’Matic phone access</title><h1>'+status+'</h1>'+content);
  }
  if (await distribution(req,res,{origin,isIdle,shutdown:respond=>{draining=true;respond();server.close();server.closeIdleConnections();}}))return;
  if(draining)return reply(res,503,'the app is restarting');
  if (req.method === 'GET' && ['/health','/health?desktop=tab-icon-v2'].includes(req.url)) {
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'X-Converter-Version':version });
    return res.end('converter-omatic-ready');
  }
  if (['GET','HEAD'].includes(req.method) && req.url === '/tab-icon-v2.png') {
    res.writeHead(200, {'Content-Type':'image/png','Content-Length':tabIcon.length,'Cache-Control':'public, max-age=86400','X-Content-Type-Options':'nosniff'});
    return res.end(req.method==='HEAD' ? undefined : tabIcon);
  }
  if (['GET','HEAD'].includes(req.method) && ['/favicon.ico','/favicon.ico?v=1'].includes(req.url)) {
    res.writeHead(200, {'Content-Type':'image/x-icon','Content-Length':favicon.length,'Cache-Control':'public, max-age=86400','X-Content-Type-Options':'nosniff'});
    return res.end(req.method==='HEAD' ? undefined : favicon);
  }
  if (req.method === 'GET' && req.url === '/') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    return res.end(page);
  }

  if (req.method === 'GET' && req.url.startsWith('/download-progress?')) {
    const id = new URL(req.url, origin).searchParams.get('id');
    if (!id || !/^[0-9a-f-]{36}$/i.test(id)) return reply(res, 400, 'invalid download id');
    const status = downloadProgress.get(id);
    res.writeHead(200, { 'Content-Type':'application/json; charset=utf-8', 'Cache-Control':'no-store' });
    return res.end(JSON.stringify(status || {stage:'starting', percentage:null}));
  }
  if (req.method === 'GET' && wordScripts.has(req.url)) {
    res.writeHead(200, {'Content-Type':'text/javascript; charset=utf-8','Cache-Control':'no-cache','X-Content-Type-Options':'nosniff'});
    return res.end(wordScripts.get(req.url));
  }
  if (['/api/pixel-webp','/api/pixel-decode'].includes(req.url)) return pixelWebp(req,res,origin);
  if (req.method==='GET'&&pixelScripts.has(req.url)) {
    res.writeHead(200,{'Content-Type':req.url.endsWith('.glsl')?'text/plain; charset=utf-8':'text/javascript; charset=utf-8','Cache-Control':'no-cache','X-Content-Type-Options':'nosniff'});
    return res.end(pixelScripts.get(req.url));
  }
  if (await localWordFinder(req,res,origin)) return;
  if (await wordFinder(req,res,origin)) return;
  if (await workflows(req, res, origin)) return;
  if (await toolbox(req, res, origin)) return;
  if (req.method === 'POST' && (req.url === '/presence' || req.url === '/leave')) {
    if (req.headers.origin !== origin) return reply(res, 403, 'invalid origin');
    let body = '';
    for await (const chunk of req) {
      body += chunk;
      if (body.length > 100) return reply(res, 413, 'invalid request');
    }
    if (!/^[a-zA-Z0-9-]{1,80}$/.test(body)) return reply(res, 400, 'invalid request');
    lastActivity = Date.now();
    if (req.url === '/presence') clients.set(body, lastActivity);
    else clients.delete(body);
    res.writeHead(204);
    return res.end();
  }

  if (req.url === '/api/tiktok/sign-in') {
    if (req.method !== 'POST' || req.headers.origin !== origin || req.headers['x-converter'] !== '1') {
      return reply(res,403,'open sign-in from the downloader on this pc');
    }
    if (!tikTokProfile) return reply(res, 403, 'tiktok sign-in is available only in the installed windows desktop app');
    if (busy) return reply(res, 409, 'wait for the current download to finish first');
    try {
      if (!await openTikTokSignIn()) return reply(res, 422, 'google chrome is required for separate tiktok sign-in');
      return reply(res,200,'sign in on tiktok, close the separate chrome window, then retry your download here');
    } catch { return reply(res,422,'could not open the separate tiktok sign-in window'); }
  }

  if (req.method !== 'POST' || !['/mp3', '/video'].includes(req.url)) return reply(res, 404, 'page not found');
  if (req.headers.origin !== origin || req.headers['x-converter'] !== '1') return reply(res, 403, 'submit from the local website');
  if (busy) return reply(res, 429, 'one conversion is already running');
  const audio = req.url === '/mp3';
  const limit = audio ? maxBytes : 4096;
  if (Number(req.headers['content-length']) > limit) return reply(res, 413, 'file or link is too large');
  busy = true;
  const progressId = req.headers['x-download-id'];
  const progress = {stage:'starting', percentage:null};
  if (!audio && typeof progressId === 'string' && /^[0-9a-f-]{36}$/i.test(progressId)) downloadProgress.set(progressId, progress);
  let dir;
  try {
    dir = await mkdtemp(join(tmpdir(), 'converter-'));
    const input = join(dir, 'input.mp4');
    let bytes = 0;
    async function* boundedBody() {
      for await (const chunk of req) {
        bytes += chunk.length;
        if (bytes > limit) throw new Error('file or link is too large');
        yield chunk;
      }
    }
    let file;
    let quality = '';
    let downloadName = 'audio.mp3';
    if (audio) {
      await pipeline(boundedBody(), fs.createWriteStream(input));
      file = join(dir, 'audio.mp3');
      await run('ffmpeg', ['-nostdin','-v','error','-protocol_whitelist','file','-i',input,'-map','0:a:0','-c:a','libmp3lame','-q:a','2',file], options);
    } else {
      const chunks = [];
      for await (const chunk of boundedBody()) chunks.push(chunk);
      let url;
      try { url = new URL(Buffer.concat(chunks).toString().trim()); } catch {}
      if (!url || url.protocol !== 'https:' || !sites.has(url.hostname) || url.username || url.password || url.port) {
        return reply(res, 400, 'paste a valid youtube, tiktok, facebook, instagram or x video link');
      }
      const requestedFormat = req.headers['x-format'] === 'mp3' ? 'mp3' : 'mp4';
      const resolution = requestedFormat === 'mp4' ? parseResolution(req.headers['x-resolution']) : 1080;
      if (resolution === null) return reply(res, 400, 'choose 360p, 480p, 720p or 1080p');
      const fpsCap = requestedFormat === 'mp4' ? parseDownloadFps(req.headers['x-fps']) : 60;
      if (fpsCap === null) return reply(res, 400, 'choose up to 24, 30 or 60 fps');
      const audioQuality = {low:'7',standard:'4',high:'0'}[getSettings().audioQuality] || '0';
      const formatArgs = requestedFormat === 'mp3'
        ? ['-f','bestaudio/best','--extract-audio','--audio-format','mp3','--audio-quality',audioQuality]
        : videoArgs(resolution,fpsCap);
      const twitterHosts = new Set(['twitter.com', 'www.twitter.com', 'mobile.twitter.com', 'm.twitter.com', 'x.com', 'www.x.com', 'mobile.x.com']);
      const extractorArgs = twitterHosts.has(url.hostname) ? ['--extractor-args', 'twitter:api=syndication'] : [];
      const controller = new AbortController();
      res.on('close', () => { if (!res.writableEnded) controller.abort(); });
      const downloadArgs = ['--ignore-config','--no-playlist','--newline','--progress','--progress-delta','0.3','--progress-template','download:DL|%(info.vcodec)s|%(progress.downloaded_bytes)s|%(progress.total_bytes)s|%(progress.total_bytes_estimate)s|%(progress.status)s|%(progress.speed)s|%(progress.eta)s','--socket-timeout','20','--js-runtimes','node','--max-filesize','2G','--windows-filenames',...extractorArgs,...formatArgs,'-o',join(dir,'%(title).180B.%(ext)s'),'--',url.href];
      let result;
      try {
        result = await runDownloader(downloadArgs, controller.signal, progress);
      } catch (error) {
        const directTikTok = ['tiktok.com','www.tiktok.com','m.tiktok.com'].includes(url.hostname)
          && /^\/@[\w.]+\/video\/\d{10,25}\/?$/i.test(url.pathname);
        const loginRequired = /tiktok is requiring login/i.test(error.stderr || '');
        const profile = tikTokProfile && join(tikTokProfile, 'Default');
        if (!directTikTok || !loginRequired || controller.signal.aborted || !profile) throw error;
        if (!fs.existsSync(join(profile,'Network','Cookies'))) {
          return reply(res,428,'this tiktok link requires sign-in. open the separate tiktok window to continue.');
        }
        const cleanUrl = 'https://www.tiktok.com' + url.pathname.replace(/\/$/,'');
        Object.assign(progress, {stage:'connecting to tiktok', percentage:null, downloadedBytes:null, totalBytes:null, speed:null, eta:null});
        try {
          result = await runDownloader(['--use-extractors','TikTok','--cookies-from-browser','chrome:' + profile,
            ...downloadArgs.slice(0,-1).map(arg => requestedFormat === 'mp4' ? arg.replaceAll('[fps<=','[fps<=?') : arg), cleanUrl], controller.signal, progress);
        } catch (signedInError) {
          if (controller.signal.aborted) throw signedInError;
          if (/could not copy chrome cookie database/i.test(signedInError.stderr || '')) {
            throw new Error('close the separate tiktok sign-in window and try again');
          }
          if (/requiring login|failed to decrypt/i.test(signedInError.stderr || '')) {
            return reply(res,428,'the separate tiktok sign-in is unavailable or expired. sign in again, close the window and retry.');
          }
          throw new Error('the signed-in tiktok download failed. try again or import the clip as a local file');
        }
      }
      Object.assign(progress, {stage:'preparing', percentage:null, downloadedBytes:null, totalBytes:null, speed:null, eta:null});
      const files = await readdir(dir);
      downloadName = files.find(name => name.toLowerCase().endsWith('.' + requestedFormat));
      if (!downloadName) {
        const skipped = /larger than max-filesize|larger than the maximum|file is larger/i.test(result.stdout + result.stderr);
        return reply(res, 422, skipped ? 'the selected video exceeds the 2 gb download limit' : 'could not create the requested file. the video may be unavailable or unsupported.');
      }
      file = join(dir, downloadName);
      if (requestedFormat === 'mp4') {
        const info = await run('ffprobe',['-v','error','-select_streams','v:0','-show_entries','stream=width,height,avg_frame_rate','-of','json',file],options);
        const { width, height, avg_frame_rate } = JSON.parse(info.stdout).streams[0];
        if (Math.min(width,height) > resolution) return reply(res, 422, 'no source quality at or below '+resolution+'p is available. try a higher quality.');
        const [frames, seconds] = avg_frame_rate.split('/').map(Number);
        if (!seconds || !Number.isFinite(frames/seconds) || frames/seconds > fpsCap + 0.02) {
          return reply(res,422,'no source format at or below '+fpsCap+' fps is available. try a higher frame rate.');
        }
        quality = width + 'x' + height + (seconds ? ' / ' + Math.round(frames/seconds) + ' fps' : '');
      }
    }
    const { size } = await stat(file);
    if (size > maxBytes) return reply(res, 413, 'the output exceeds 2 gb');
    let savedPath = '';
    if (!audio) {
      Object.assign(progress, {stage:'saving', percentage:null});
      if (!phoneMode) savedPath = await saveOutput(file,downloadName);
      Object.assign(progress, {stage:'transferring', percentage:null});
    }
    await archiveOutput(file,downloadName);
    res.writeHead(200, { 'Content-Type': (audio || downloadName.toLowerCase().endsWith('.mp3')) ? 'audio/mpeg' : 'video/mp4', 'Content-Length': size, 'X-Quality': quality, 'X-Filename': encodeURIComponent(downloadName), 'X-Saved-Path':encodeURIComponent(savedPath) });
    await pipeline(fs.createReadStream(file), res);
  } catch (error) {
    if (!res.headersSent && !res.destroyed) {
      const detail = error.stderr?.split(/\r?\n/).filter(line => line.startsWith('ERROR:')).at(-1);
      const message = error.code === 'ENOENT' ? 'missing tool: ' + error.path : audio ? 'could not convert this file. check that it has an audio track.' : detail || error.message || 'could not download this video';
      reply(res, 422, message);
    }
  } finally {
    try {
      if (dir && getSettings().autoCleanup) {
        try {
          await rm(dir, { recursive:true, force:true, maxRetries:10, retryDelay:300 });
        } catch (error) {
          console.error('could not remove download temporary files:', error.message);
          const timer = setTimeout(() => rm(dir, {recursive:true, force:true, maxRetries:10, retryDelay:500}).catch(() => {}), 5000);
          timer.unref();
        }
      }
    }
    finally {
      busy = false;
      if (progressId && downloadProgress.has(progressId)) {
        const timer = setTimeout(() => downloadProgress.delete(progressId), 60_000);
        timer.unref();
      }
    }
  }
});
server.listen(port, '127.0.0.1', () => { console.log(origin); if (phoneMode) startPhoneGateway(port); });
setInterval(() => {
  const now = Date.now();
  for (const [id, seen] of clients) {
    if (now - seen > 120_000) clients.delete(id);
  }
  if (!phoneMode && !busy && !wordFinderBusy() && !localWordsBusy() && !activeJobs() && !workflowBusy() && clients.size === 0 && now - lastActivity > 10_000) {
    server.close();
  }
}, 2_000).unref();



