import {archiveOutput} from './release-support.mjs';
import {mediaModes,probeMedia,runMediaTool,createPreview} from './media-tools.mjs';
import { chooseEncoder, detectHardware, getSettings, saveSettings, saveOutput } from './hardware.mjs';
import fs from 'node:fs';
import { mkdir, mkdtemp, rm, stat, readdir, copyFile, link } from 'node:fs/promises';
import { spawn, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { pipeline } from 'node:stream/promises';
import { tmpdir } from 'node:os';
import { join, basename } from 'node:path';

const run = promisify(execFile);
const jobs = new Map();
// Work done for a workflow. It has no page of its own and is not saved until the chain ends.
const steps = new Set();
const modelBusy = () => [...jobs.values(),...steps].some(j=>j.state==='processing'&&j.localModel);
const usesModel = settings => settings?.mode==='upscale'||(settings?.mode==='clean'&&['vocals','instrumental'].includes(settings.operation));
let zipActive=0;
const root = await mkdtemp(join(tmpdir(), 'converter-toolbox-'));
const maxBytes = 2 * 1024 ** 3;
const formats = {
  video: ['mp4', 'mov', 'webm', 'avi', 'mkv'],
  audio: ['mp3', 'wav', 'flac', 'aac', 'ogg', 'm4a'],
  image: ['png', 'jpg', 'webp', 'bmp', 'tiff', 'ico']
};
const codecs = {
  mp4: ['-c:v', 'libx264', '-preset', 'medium', '-crf', '22', '-c:a', 'aac'],
  mov: ['-c:v', 'libx264', '-preset', 'medium', '-crf', '22', '-c:a', 'aac'],
  mkv: ['-c:v', 'libx264', '-preset', 'medium', '-crf', '22', '-c:a', 'aac'],
  avi: ['-c:v', 'mpeg4', '-q:v', '4', '-c:a', 'libmp3lame'],
  webm: ['-c:v', 'libvpx-vp9', '-crf', '30', '-b:v', '0', '-c:a', 'libopus'],
  mp3: ['-c:a', 'libmp3lame'], wav: ['-c:a', 'pcm_s16le'],
  flac: ['-c:a', 'flac'], aac: ['-c:a', 'aac'], ogg: ['-c:a', 'libvorbis'],
  m4a: ['-c:a', 'aac']
};
const codecProfiles = new Map([
  ["h264", {ext:"mp4", audio:"aac"}],
  ["hevc", {ext:"mp4", video:"libx265", audio:"aac"}],
  ["vp9", {ext:"webm", video:"libvpx-vp9", audio:"libopus"}],
]);
const mime = { txt:'text/plain; charset=utf-8', wav:'audio/wav', flac:'audio/flac', mkv:'video/x-matroska', avi:'video/x-msvideo', mp4:'video/mp4', mov:'video/quicktime', webm:'video/webm', mp3:'audio/mpeg', gif:'image/gif', jpg:'image/jpeg', png:'image/png', webp:'image/webp' };
const json = (res, code, data) => { res.writeHead(code, {'Content-Type':'application/json'}); res.end(JSON.stringify(data)); };
const cleanName = name => basename(name).replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').replace(/[. ]+$/, '').slice(0, 150) || 'file';
const publicJob = job => ({id:job.id, name:job.name, state:job.state, progress:job.progress, stage:job.stage, error:job.error, size:job.size, outputSize:job.outputSize, outputName:job.outputName, history:job.history, kind:job.kind, duration:job.duration, report:job.media?.report, fps:job.media?.fps, hasAudio:job.audio, videoCodec:job.media?.video?.codec_name, method:job.method, width:job.width, height:job.height, outputs:job.outputs, encoder:job.encoder, savedPath:job.savedPath, saveError:job.saveError, fallbackReason:job.fallbackReason});
const num = (v, min, max, fallback) => Number.isFinite(Number(v)) ? Math.min(max, Math.max(min, Number(v))) : fallback;

async function readJson(req) {
  let body = '';
  for await (const chunk of req) {
    body += chunk;
    if (body.length > 16384) throw new Error('settings are too large');
  }
  return JSON.parse(body);
}
function command(job, exe, args, duration, phaseStart=0, phaseScale=1) {
  return new Promise((resolve, reject) => {
    if (job.cancelled) return reject(new Error('cancelled'));
    const proc = spawn(exe, args, {windowsHide:true});
    job.proc = proc;
    let err = '', pending = '';
    proc.stderr.on('data', chunk => { err = (err + chunk).slice(-12000); });
    proc.stdout.on('data', chunk => {
      pending += chunk;
      const lines = pending.split(/\r?\n/);
      pending = lines.pop();
      for (const line of lines) {
        const [key, value] = line.split('=');
        if (key === 'out_time_us' && duration > 0) {
          job.progress = Math.min(99, Math.max(0, Math.round(phaseStart + (Number(value) / 1e6 / duration) * phaseScale)));
        }
      }
    });
    proc.on('error', reject);
    proc.on('close', code => {
      job.proc = null;
      if (job.cancelled) reject(new Error('cancelled'));
      else if (code !== 0) reject(new Error(err.split(/\r?\n/).filter(Boolean).slice(-3).join(' ').slice(0, 500) || exe + ' failed'));
      else resolve();
    });
  });
}
async function inspect(job) {
  try { job.media=await probeMedia(job.input,{name:job.name}); }
  catch { throw new Error('could not read this file. check that it is a valid, supported media file.'); }
  const {kind,audio,duration,width,height}=job.media;
  Object.assign(job,{kind,duration,width,height});
  job.audio=!!audio;
  job.audioChannels=Number(audio?.channels)||2;
  job.audioSampleRate=Number(audio?.sample_rate)||44100;
  job.outputs=kind === 'video' && job.audio ? [...formats.video,...formats.audio] : formats[kind];
  job.state = 'ready';
  job.stage = 'ready';
}

const audioOptions = {
  mp3:['-c:a','libmp3lame'], wav:['-c:a','pcm_s16le'], flac:['-c:a','flac'],
  aac:['-c:a','aac'], ogg:['-c:a','libvorbis'], m4a:['-c:a','aac']
};
function dimensions(value) {
  const height = Number(value);
  return [240,360,480,720,1080,1440,2160].includes(height) ? height : null;
}

function audioBitrate(job, format, bitrate, channels, sampleRate) {
  if (format !== 'ogg') return bitrate;
  const count = Number(channels) || job.audioChannels;
  const rate = Number(sampleRate) || job.audioSampleRate;
  return Math.min(bitrate, Math.max(32, Math.floor(192 * count * rate / 44100)));
}
function videoArgs(encoder, quality) {
  const values = { high:18, balanced:22, small:28 };
  const q = values[quality] ?? 22;
  if (!encoder) return ['-c:v','libx264','-preset','medium','-crf',String(q)];
  if (encoder.id === 'nvenc') return ['-c:v',encoder.codec,'-preset','p5','-rc','vbr','-cq',String(q + 1),'-b:v','0'];
  if (encoder.id === 'amf') return ['-c:v',encoder.codec,'-quality','quality','-rc','cqp','-qp_i',String(q),'-qp_p',String(q)];
  return ['-c:v',encoder.codec,'-global_quality',String(q)];
}
function bitrateArgs(encoder, bitrate, quality) {
  if (encoder.id === 'nvenc') return ['-c:v',encoder.codec,'-preset',quality === 'slow' ? 'p6' : quality === 'fast' ? 'p3' : 'p5','-rc','vbr','-b:v',bitrate+'k','-maxrate',bitrate+'k','-bufsize',(bitrate*2)+'k'];
  if (encoder.id === 'amf') return ['-c:v',encoder.codec,'-quality',quality === 'fast' ? 'speed' : 'quality','-rc','vbr_peak','-b:v',bitrate+'k','-maxrate',bitrate+'k','-bufsize',(bitrate*2)+'k'];
  return ['-c:v',encoder.codec,'-b:v',bitrate+'k','-maxrate',bitrate+'k','-bufsize',(bitrate*2)+'k'];
}
async function convert(job, options) {
  const { mode, format } = options;
  const config = getSettings();
  let ext = format;
  let duration = job.duration;
  let args = ['-hide_banner','-nostdin','-v','error','-y'];
  let encoder = null;
  let gpuArgs = null;
  let cpuArgs = null;
  let videoFilter = null;
  let compressionTargetBytes = 0;
  let compressionBitrate = 0;
  let compressionPreset = 'medium';
  let compressionAudio = [];
  let compressionAudioRate = 0;
  let isVideoEncode = false;
  job.encoder = 'cpu';
  job.fallbackReason = '';
  job.savedPath = '';
  job.saveError = '';

  if (mode === 'codec') {
    if (job.kind !== 'video') throw new Error('choose a video file');
    const profile = codecProfiles.get(options.codec);
    if (!profile) throw new Error('choose a supported codec');
    ext = profile.ext;
    args.push('-protocol_whitelist','file,pipe','-i',job.input,'-map','0:'+job.media.video.index,'-map','0:a:0?');
    const vf = ['-vf','pad=ceil(iw/2)*2:ceil(ih/2)*2','-pix_fmt','yuv420p'];
    const audio = ['-c:a',profile.audio,'-b:a','192k'];
    const container = ext === 'mp4' ? ['-movflags','+faststart'] : [];
    if (options.codec === 'h264') {
      isVideoEncode = true;
      encoder = await chooseEncoder();
      gpuArgs = encoder ? [...args,...videoArgs(encoder,config.videoQuality),...vf,...audio,...container] : null;
      cpuArgs = [...args,...videoArgs(null,config.videoQuality),...vf,...audio,...container];
    } else {
      const q = {high:19,balanced:24,small:30}[config.videoQuality] ?? 24;
      args.push('-c:v',profile.video,'-crf',String(q),...vf,...audio,...container);
      if (options.codec === 'hevc') args.push('-preset','fast','-tag:v','hvc1');
      else args.push('-b:v','0','-deadline','good','-cpu-used','4','-row-mt','1');
    }
  } else if (mode === 'convert') {
    if (!job.outputs?.includes(format)) throw new Error('this output format is not supported for the input');
    args.push('-i', job.input);
    if (job.kind === 'image') {
      if (format === 'ico') args.push('-vf','scale=256:256:force_original_aspect_ratio=decrease,pad=256:256:(ow-iw)/2:(oh-ih)/2:color=0x00000000');
      args.push('-frames:v','1');
    } else if (formats.audio.includes(format)) {
      args.push('-map','0:a:0','-vn',...audioOptions[format]);
      if (!['wav','flac'].includes(format)) {
        const bitrate = {low:96,standard:192,high:320}[config.audioQuality] || 320;
        args.push('-b:a',audioBitrate(job,format,bitrate)+'k');
      }
    } else if (job.kind === 'video' && ['mp4','mov','mkv'].includes(format)) {
      isVideoEncode = true;
      encoder = await chooseEncoder();
      const vf = ['-vf','scale=trunc(iw/2)*2:trunc(ih/2)*2','-pix_fmt','yuv420p'];
      gpuArgs = encoder ? [...args,...videoArgs(encoder,config.videoQuality),...vf,'-c:a','aac'] : null;
      cpuArgs = [...args,...videoArgs(null,config.videoQuality),...vf,'-c:a','aac'];
    } else {
      if (job.kind === 'video' && format === 'webm') {
        args.push('-c:v','libvpx-vp9','-crf',String(({high:24,balanced:30,small:36})[config.videoQuality] ?? 30),'-b:v','0','-c:a','libopus');
      } else if (job.kind === 'video' && format === 'avi') {
        args.push('-c:v','mpeg4','-q:v',String(({high:2,balanced:4,small:7})[config.videoQuality] ?? 4),'-c:a','libmp3lame');
      } else args.push(...codecs[format]);
    }
  } else if (mode === 'extract') {
    if (!job.audio) throw new Error('this video has no audio track');
    if (!audioOptions[format]) throw new Error('choose a supported audio format');
    args.push('-i',job.input,'-map','0:a:0','-vn',...audioOptions[format]);
    if (!['wav','flac'].includes(format)) args.push('-b:a',audioBitrate(job,format,Math.round(num(options.bitrate,32,320,192)),options.channels,options.sampleRate)+'k');
    if (options.sampleRate !== 'source') args.push('-ar',String(Math.round(num(options.sampleRate,8000,192000,44100))));
    if (options.channels === '1' || options.channels === '2') args.push('-ac',options.channels);
  } else if (mode === 'gif') {
    if (job.kind !== 'video') throw new Error('choose a video for the gif maker');
    const start = num(options.start,0,Math.max(0,job.duration),0);
    const end = num(options.end,0,Math.max(0,job.duration),job.duration);
    if (!job.duration || end <= start) throw new Error('the end time must be after the start time and within the video');
    duration = end - start;
    ext = 'gif';
    const fps = Math.round(num(options.fps,1,30,12));
    const height = dimensions(options.resolution);
    const scale = height ? 'scale=-2:min(ih\\,'+height+'):flags=lanczos,' : '';
    args.push('-ss',String(start),'-t',String(duration),'-i',job.input,'-filter_complex','fps='+fps+','+scale+'split[a][b];[a]palettegen=stats_mode=diff[p];[b][p]paletteuse=dither=sierra2_4a','-loop',options.loop === 'once' ? '-1' : '0');
  } else if (mode === 'compress') {
    if (job.kind !== 'video' || !job.duration) throw new Error('choose a video with a known duration');
    ext = 'mp4';
    isVideoEncode = true;
    const height = dimensions(options.resolution);
    videoFilter = height ? 'scale=-2:min(ih\\,'+height+'),scale=trunc(iw/2)*2:trunc(ih/2)*2' : 'scale=trunc(iw/2)*2:trunc(ih/2)*2';
    const target = num(options.target,0.1,2048,20);
    const audioRate = job.audio ? 96 : 0;
    const targetRate = Math.floor(target * 1024 * 1024 * 8 / job.duration / 1000 * 0.96 - audioRate);
    if (targetRate < 50) throw new Error('target size is too small for this video duration');
    const requestedRate = Number(options.videoBitrate) || targetRate;
    const sourceRate = Math.max(50, Math.floor(job.size * 8 / job.duration / 1000) - audioRate);
    const bitrate = Math.max(50, Math.min(targetRate, requestedRate, sourceRate, 100000));
    const preset = ['fast','medium','slow'].includes(options.quality) ? options.quality : 'medium';
    const audio = job.audio ? ['-c:a','aac','-b:a',audioRate+'k'] : ['-an'];
    compressionTargetBytes = target * 1024 * 1024;
    compressionBitrate = bitrate;
    compressionPreset = preset;
    compressionAudio = audio;
    compressionAudioRate = audioRate;
    encoder = await chooseEncoder();
    if (encoder) gpuArgs = [...args,'-i',job.input,...bitrateArgs(encoder,bitrate,preset),'-vf',videoFilter,'-pix_fmt','yuv420p',...audio,'-movflags','+faststart'];
    const common = ['-i',job.input,'-c:v','libx264','-preset',preset,'-b:v',bitrate+'k','-vf',videoFilter,'-pix_fmt','yuv420p'];
    cpuArgs = { common, audio, passlog:join(job.dir,'pass') };
  } else throw new Error('unknown tool');

  job.outputName = cleanName(job.name.replace(/\.[^.]+$/, '')) + (mode === 'compress' ? '-compressed' : mode === 'codec' ? '-'+options.codec : '') + '.' + ext;
  job.output = join(job.dir,'result.'+ext);
  const suffix = ['-progress','pipe:1',job.output];
  if (isVideoEncode && encoder) {
    job.encoder = 'gpu · ' + encoder.label;
    job.stage = mode === 'compress' ? 'compressing' : 'converting';
    try {
      await command(job,'ffmpeg',[...gpuArgs,...suffix],duration,0,99);
      if (mode === 'compress') {
        const firstSize = (await stat(job.output)).size;
        if (firstSize > compressionTargetBytes * 1.03 && compressionBitrate > 50) {
          const audioBytes = compressionAudioRate * 1000 * duration / 8;
          const adjusted = Math.max(50, Math.floor(compressionBitrate * Math.max(1,compressionTargetBytes-audioBytes) / Math.max(1,firstSize-audioBytes) * 0.97));
          if (adjusted < compressionBitrate) {
            job.stage = 'adjusting to target size';
            job.progress = 0;
            const retryArgs = [...args,'-i',job.input,...bitrateArgs(encoder,adjusted,compressionPreset),'-vf',videoFilter,'-pix_fmt','yuv420p',...compressionAudio,'-movflags','+faststart'];
            await command(job,'ffmpeg',[...retryArgs,...suffix],duration,0,99);
          }
        }
      }
    } catch (error) {
      if (job.cancelled) throw error;
      job.fallbackReason = encoder.label + ' could not encode this file; used cpu';
      job.encoder = 'cpu';
      job.progress = 0;
      job.stage = 'gpu unavailable for this file · retrying on cpu';
      await rm(job.output,{force:true});
      encoder = null;
    }
  }
  if (!isVideoEncode || !encoder) {
    job.encoder = 'cpu';
    if (mode === 'compress') {
      job.stage = 'analyzing · pass 1 of 2';
      await command(job,'ffmpeg',['-hide_banner','-nostdin','-v','error','-y',...cpuArgs.common,'-pass','1','-passlogfile',cpuArgs.passlog,'-an','-f','null',process.platform === 'win32' ? 'NUL' : '/dev/null','-progress','pipe:1'],duration,0,48);
      job.stage = 'compressing · pass 2 of 2';
      await command(job,'ffmpeg',['-hide_banner','-nostdin','-v','error','-y',...cpuArgs.common,'-pass','2','-passlogfile',cpuArgs.passlog,...cpuArgs.audio,'-movflags','+faststart',...suffix],duration,48,51);
    } else {
      job.stage = mode === 'gif' ? 'rendering preview' : 'converting';
      await command(job,'ffmpeg',[...(isVideoEncode ? cpuArgs : args),...suffix],duration,0,99);
    }
  }
  job.outputSize = (await stat(job.output)).size;
  if (job.step) return;
  if (mode !== 'gif') {
    try { if (!process.argv.includes('--phone')) job.savedPath = await saveOutput(job.output,job.outputName); }
    catch (error) { job.saveError = error.message; }
  }
  job.history=await archiveOutput(job.output,job.outputName);
  job.progress=100;
  job.stage = 'complete';
  job.state = 'done';
}

async function startMediaTool(job,settings) {
  const sources=job.sources??(settings.mode==='merge'?settings.ids.map(id=>jobs.get(id)):[job]);
  for(const source of sources)source.touched=Date.now();
  const controller=job.controller;
  const gpu=getSettings().hardwareAcceleration;
  const videoOutput=['merge','trim'].includes(settings.mode)&&settings.method!=='lossless'&&settings.format!=='webm';
  await runMediaTool(job,settings,{sources,gpu,signal:controller.signal,encoder:videoOutput?await chooseEncoder():null});
  controller.signal.throwIfAborted();
  if(job.step)return;
  try { if(!process.argv.includes('--phone')&&!process.env.CONVERTER_QA_PORT)job.savedPath=await saveOutput(job.output,job.outputName); }
  catch(e){job.saveError=e.message;}
  job.history=await archiveOutput(job.output,job.outputName);
  job.progress=100;job.stage='complete';job.state='done';
}
async function sendMedia(req,res,path,name){
  const size=(await stat(path)).size;
  let start=0,end=size-1;
  const headers={'Content-Type':mime[name.split('.').pop().toLowerCase()]||'application/octet-stream',
    'Accept-Ranges':'bytes','Cache-Control':'no-store','X-Content-Type-Options':'nosniff',
    'Content-Disposition':"inline; filename*=UTF-8''"+encodeURIComponent(name)};
  if(req.headers.range){
    const m=/^bytes=(\d*)-(\d*)$/.exec(req.headers.range);
    if(m&&(m[1]||m[2])){
      if(m[1]){start=Number(m[1]);end=m[2]?Math.min(end,Number(m[2])):end;}
      else start=Math.max(0,size-Number(m[2]));
    }else start=size;
    if(start>=size||start>end){res.writeHead(416,{...headers,'Content-Range':'bytes */'+size});res.end();return;}
    headers['Content-Range']='bytes '+start+'-'+end+'/'+size;
  }
  headers['Content-Length']=Math.max(0,end-start+1);
  res.writeHead(req.headers.range?206:200,headers);
  if(!size){res.end();return;}
  await pipeline(fs.createReadStream(path,{start,end}),res);
}
export const uploadedJob = id => { const job = jobs.get(id); return job?.media && !job.result ? job : null; };
// Runs one tool on a file for a workflow, with the same code as the tool's own page.
export async function runStep({name,input,sources,prepare,signal,onStart}) {
  signal.throwIfAborted();
  const id = crypto.randomUUID(), dir = join(root,'step-'+id);
  await mkdir(dir);
  const job = {id,dir,name,input,step:true,state:'processing',stage:'reading file',progress:0,cancelled:false,controller:new AbortController()};
  const abort = () => { job.cancelled = true; job.controller.abort(); job.proc?.kill(); };
  signal.addEventListener('abort',abort,{once:true});
  steps.add(job);
  onStart(job);
  try {
    job.size = (await stat(input)).size;
    await inspect(job);
    if (sources) {
      job.sources = sources.map(s => ({name:s.name,input:s.path}));
      for (const source of job.sources) await inspect(source);
    }
    signal.throwIfAborted();
    const settings = prepare(job);
    job.state = 'processing';
    if (usesModel(settings)) {
      while (modelBusy()) {
        job.stage = 'waiting for another local model job';
        await new Promise(resolve => setTimeout(resolve,250));
        signal.throwIfAborted();
      }
      job.localModel = true;
    }
    await (mediaModes.has(settings.mode) ? startMediaTool : convert)(job,settings);
    signal.throwIfAborted();
    if (!job.outputSize) throw new Error('the result was empty');
    job.progress = 100;
    return job;
  } catch (error) {
    await rm(dir,{recursive:true,force:true,maxRetries:5,retryDelay:200}).catch(() => {});
    throw error;
  } finally { signal.removeEventListener('abort',abort); steps.delete(job); }
}
// Turns the end of a workflow into a normal finished job, so saving, previews and zip work as usual.
export async function addResult(source,name) {
  const id = crypto.randomUUID(), dir = join(root,id), outputName = cleanName(name);
  const output = join(dir,'result.'+outputName.split('.').pop());
  await mkdir(dir);
  try {
    await link(source,output).catch(() => copyFile(source,output));
    const job = {id,dir,name:outputName,outputName,output,input:output,result:true,state:'done',stage:'complete',progress:100,outputSize:(await stat(output)).size,touched:Date.now()};
    try { if (!process.argv.includes('--phone')) job.savedPath = await saveOutput(output,outputName); }
    catch (error) { job.saveError = error.message; }
    job.history = await archiveOutput(output,outputName);
    jobs.set(id,job);
    return publicJob(job);
  } catch (error) { await rm(dir,{recursive:true,force:true}); throw error; }
}
export function activeJobs() { return [...jobs.values()].some(j => ['uploading','processing'].includes(j.state)||j.previews?.size)||zipActive>0; }
export async function toolbox(req, res, origin) {
  if (!req.url.startsWith('/api/')) return false;
  try {
    if (req.method !== 'GET' && (req.headers.origin !== origin || req.headers['x-converter'] !== '1')) { json(res,403,{error:'invalid request'}); return true; }
    const parts = new URL(req.url, origin).pathname.split('/').filter(Boolean);
    if (req.url === '/api/settings?hardware=0' && req.method === 'GET') {
    json(res,200,{settings:getSettings()}); return true;
  }
  if (req.url === '/api/settings' && req.method === 'GET') {
      json(res,200,{ settings:getSettings(), hardware:await detectHardware() }); return true;
    }
    if (req.url === '/api/settings' && req.method === 'POST') {
      json(res,200,{ settings:await saveSettings(await readJson(req)), hardware:await detectHardware() }); return true;
    }

    if (parts[1] === 'jobs' && parts.length === 2 && req.method === 'POST') {
      const id = crypto.randomUUID();
      const dir = await mkdir(join(root,id), {recursive:true}).then(() => join(root,id));
      const job = {id,dir,state:'uploading',stage:'uploading',progress:0,cancelled:false,name:cleanName(decodeURIComponent(req.headers['x-filename'] || 'file')),size:0,touched:Date.now()};
      job.input = join(dir,'input');
      jobs.set(id,job);
      try {
        let size = 0;
        async function* bounded() {
          for await (const chunk of req) {
            size += chunk.length;
            if (size > maxBytes) throw new Error('file exceeds the 2 gb limit');
            yield chunk;
          }
        }
        await pipeline(bounded(), fs.createWriteStream(job.input));
        job.size = size;
        job.state = 'processing';
        job.stage = 'detecting format';
        await inspect(job);
        json(res,201,publicJob(job));
      } catch (e) { jobs.delete(id); await rm(dir,{recursive:true,force:true}); throw e; }
      return true;
    }
    const job = jobs.get(parts[2]);
    if (job) job.touched = Date.now();
    if (parts[1] === 'jobs' && job && parts.length === 3 && req.method === 'GET') { json(res,200,publicJob(job)); return true; }
    if (parts[1] === 'jobs' && job && parts[3] === 'run' && req.method === 'POST') {
      if (!['ready','done','error','cancelled'].includes(job.state)) { json(res,409,{error:'job is already running'}); return true; }
      const settings = await readJson(req);
      if(settings?.mode==='merge'&&(!Array.isArray(settings.ids)||settings.ids.length<2||settings.ids.length>20||!settings.ids.includes(job.id)||new Set(settings.ids).size!==settings.ids.length||settings.ids.some(id=>!jobs.get(id)?.media)))throw new Error('choose two to twenty uploaded video clips');
      if((settings?.mode==='upscale'||(settings?.mode==='clean'&&settings.operation!=='noise'))&&modelBusy())throw new Error('another local model is running. wait for it to finish or cancel it first');
      job.state='processing';job.progress=0;job.error=null;job.cancelled=false;job.savedPath='';job.saveError='';job.controller=new AbortController();
      job.localModel=usesModel(settings);
      const execute=mediaModes.has(settings?.mode)?startMediaTool:convert;
      execute(job,settings).catch(e=>{job.state=job.cancelled?'cancelled':'error';job.stage=job.state;job.error=job.cancelled?null:e.message;}).finally(()=>{job.controller=null;job.localModel=false;});
      json(res,202,publicJob(job)); return true;
    }
    if (parts[1] === 'jobs' && job && parts[3] === 'cancel' && req.method === 'POST') {
      job.cancelled = true;
      job.controller?.abort();
      if (job.proc) job.proc.kill();
      json(res,200,publicJob(job)); return true;
    }

    if (parts[1] === 'jobs' && job && parts[3] === 'save' && req.method === 'POST' && job.state === 'done') {
      if (!job.savedPath) job.savedPath = await saveOutput(job.output,job.outputName);
      json(res,200,{savedPath:job.savedPath}); return true;
    }
    if (parts[1] === 'jobs' && job && parts[3] === 'file' && req.method === 'GET' && job.state === 'done') {
      await sendMedia(req,res,job.output,job.outputName);
      return true;
    }
    if(parts[1]==='jobs'&&job?.media&&parts[3]==='preview'&&req.method==='GET'){
      const requested=new URL(req.url,origin).searchParams.get('kind');
      const kind=['video','audio','image'].includes(requested)?requested:'audio';
      job.previews??=new Map();
      if(!job.previews.has(kind)){
        const ctrl=new AbortController();
        const abort=()=>{if(!res.writableEnded)ctrl.abort();};
        res.once('close',abort);
        job.previews.set(kind,createPreview(job,kind,ctrl.signal).finally(()=>{res.off('close',abort);job.previews.delete(kind);}));
      }
      const preview=await job.previews.get(kind);
      await sendMedia(req,res,preview,({video:'preview.mp4',image:'preview.png',audio:'preview.mp3'})[kind]);
      return true;
    }
    if (parts[1] === 'zip' && req.method === 'POST') {
      const { ids } = await readJson(req);
      if (!Array.isArray(ids) || !ids.length || ids.length > 500) throw new Error('select completed files');
      const selected = ids.map(id => jobs.get(id));
      if (selected.some(j => !j || j.state !== 'done')) throw new Error('some files are not ready');
      const dir = await mkdtemp(join(root,'zip-'));
      zipActive++;try {
        const names = new Set();
        for (const j of selected) {
          let name = j.outputName;
          let n = 2;
          while (names.has(name.toLowerCase())) name = j.outputName.replace(/(\.[^.]+)$/, ' ('+(n++)+')$1');
          names.add(name.toLowerCase());
          await copyFile(j.output,join(dir,name));
        }
        const archive = join(root,crypto.randomUUID()+'.zip');
        await run('tar',['--format','zip','-cf',archive,'-C',dir,'--',...(await readdir(dir))],{windowsHide:true,timeout:600000});
        const size = (await stat(archive)).size;
        const savedPath = process.argv.includes('--phone') ? '' : await saveOutput(archive,'conversions.zip');
        await archiveOutput(archive,'conversions.zip');
        res.writeHead(200,{'Content-Type':'application/zip','Content-Length':size,'Content-Disposition':'attachment; filename="conversions.zip"','X-Saved-Path':encodeURIComponent(savedPath)});
        try { await pipeline(fs.createReadStream(archive),res); } finally { await rm(archive,{force:true}); }
      } finally { zipActive--; await rm(dir,{recursive:true,force:true}); }
      return true;
    }
    json(res,404,{error:'file or operation not found'}); return true;
  } catch (error) {
    if (!res.headersSent && !res.destroyed) json(res,400,{error:error.message || 'operation failed'});
    return true;
  }
}
if (process.argv.includes('--phone')) {
  setInterval(() => {
    const cutoff = Date.now() - 12 * 60 * 60 * 1000;
    for (const [id, job] of jobs) {
      if (job.touched < cutoff && !['uploading','processing'].includes(job.state)) {
        jobs.delete(id); rm(job.dir,{recursive:true,force:true}).catch(() => {});
      }
    }
  }, 15 * 60 * 1000).unref();
}
process.on('exit', () => { if (getSettings().autoCleanup) { try { fs.rmSync(root,{recursive:true,force:true}); } catch {} } });
