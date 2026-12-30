import { spawn } from 'node:child_process';
import { access, rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';
import { createInterface } from 'node:readline';
import { randomUUID } from 'node:crypto';

const base = dirname(fileURLToPath(import.meta.url));
const root = process.env.CONVERTER_AI_MODELS || join(base, '.local-ai');
const uvr = process.env.CONVERTER_UVR_MODEL;
const python = process.env.CONVERTER_PYTHON || (process.platform === 'win32'
  ? join(root, 'venv', 'Scripts', 'python.exe')
  : join(root, 'venv', 'bin', 'python'));
const worker=join(base,'ai-media-worker.py');

function child(exe, args, {signal, line, timeout = 45*60_000} = {}) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new Error('cancelled'));
    const proc = spawn(exe, args, {windowsHide:true, stdio:['ignore','pipe','pipe']});
    const abort = () => proc.kill();
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; abort(); }, timeout);
    timer.unref();
    signal?.addEventListener('abort', abort, {once:true});
    let stderr = '';
    proc.stderr.on('data', chunk => { stderr = (stderr + chunk).slice(-6000); });
    const output = createInterface({input:proc.stdout});
    output.on('line', v => { if (!signal?.aborted && line) line(v); });
    const finish = () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
      output.close();
    };
    proc.on('error', error => { finish(); reject(error); });
    proc.on('close', code => {
      finish();
      if (signal?.aborted) reject(new Error('cancelled'));
      else if (timedOut) reject(new Error('local ai processing timed out'));
      else if (code !== 0) reject(new Error(stderr.trim().split(/\r?\n/).at(-1)?.slice(0,400) || 'local ai processing failed'));
      else resolve();
    });
  });
}

async function ensureModel(model) {
  try { await Promise.all([access(python), access(model==='UVR-MDX-NET-Inst_HQ_3.onnx'&&uvr?uvr:join(root,model))]); }
  catch { throw new Error('local ai model is not installed. run install-local-ai.ps1 in the app folder.'); }
}

async function runWorker(args, {signal, onProgress, progressStart = 0}) {
  let result;
  await child(python, [worker, ...args], {signal, line(line) {
    let v;
    try { v = JSON.parse(line); } catch { return; }
    if (v.backend) result = {backend:v.backend, fallbackReason:v.fallback || undefined};
    onProgress?.(v.ratio === null ? null : Math.min(.99,progressStart + (1-progressStart)*v.ratio), v.stage);
  }});
  if (!result) throw new Error('the local model did not report a finished result');
  return result;
}

export async function upscaleImage({input, output, scale, gpu=true, signal, onProgress}) {
  if (![2,4].includes(scale)) throw new Error('choose 2x or 4x upscaling');
  await ensureModel('realesrgan-x' + scale + '.onnx');
  try {
    return await runWorker(['upscale',input,output,'--scale',String(scale),'--device',gpu?'gpu':'cpu'], {signal,onProgress});
  } catch (error) {
    await rm(output,{force:true}).catch(()=>{});
    throw error;
  }
}

export async function separateAudio({input, output, mode, gpu=true, signal, onProgress}) {
  if (!['vocals','instrumental'].includes(mode)) throw new Error('choose vocals or instrumental');
  await ensureModel('UVR-MDX-NET-Inst_HQ_3.onnx');
  const pcm = join(dirname(output),'decoded-'+randomUUID()+'.wav');
  try {
    onProgress?.(null,'decoding input audio');
    await child('ffmpeg',['-hide_banner','-nostdin','-v','error','-y','-protocol_whitelist','file','-i',input,'-map','0:a:0','-vn','-ar','44100','-ac','2','-c:a','pcm_f32le','-t','7201',pcm], {signal});
    return await runWorker(['separate',pcm,output,'--mode',mode,'--device',gpu?'gpu':'cpu'], {signal,onProgress});
  } catch (error) {
    await rm(output,{force:true}).catch(()=>{});
    throw error;
  } finally { await rm(pcm,{force:true}).catch(()=>{}); }
}
