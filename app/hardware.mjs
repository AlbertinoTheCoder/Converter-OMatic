import fs from 'node:fs';
import { access, copyFile, readFile, stat, writeFile, rename } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { dirname, isAbsolute, join, parse } from 'node:path';
import { fileURLToPath } from 'node:url';

const run = promisify(execFile);
const path = process.env.CONVERTER_DATA_DIR ? join(process.env.CONVERTER_DATA_DIR,'settings.json') : fileURLToPath(new URL('./settings.json', import.meta.url));
const defaults = { hardwareAcceleration:true, preferredEncoder:'auto', downloadFolder:'', videoQuality:'balanced', audioQuality:'high', autoCleanup:true };
let settings = { ...defaults };
try {
  const saved = JSON.parse(await readFile(path, 'utf8'));
  settings = { ...defaults, ...saved };
} catch (error) {
  if (error.code !== 'ENOENT') console.error('settings could not be read:', error.message);
}
export function getSettings() { return { ...settings }; }
export async function saveSettings(value) {
  if (typeof value.hardwareAcceleration !== 'boolean' || typeof value.autoCleanup !== 'boolean' ||
      !['auto','nvenc','amf','qsv'].includes(value.preferredEncoder) ||
      !['high','balanced','small'].includes(value.videoQuality) ||
      !['low','standard','high'].includes(value.audioQuality) ||
      typeof value.downloadFolder !== 'string') throw new Error('invalid settings');
  const folder = value.downloadFolder.trim();
  if (folder) {
    if (!isAbsolute(folder)) throw new Error('enter an absolute folder path');
    let info;
    try { info = await stat(folder); await access(folder, fs.constants.W_OK); }
    catch { throw new Error('download folder is missing or not writable'); }
    if (!info.isDirectory()) throw new Error('download folder must be a directory');
  }
  const next = { hardwareAcceleration:value.hardwareAcceleration, preferredEncoder:value.preferredEncoder, downloadFolder:folder, videoQuality:value.videoQuality, audioQuality:value.audioQuality, autoCleanup:value.autoCleanup };
  const temp = path + '.' + crypto.randomUUID() + '.tmp';
  try {
    await writeFile(temp, JSON.stringify(next, null, 2), 'utf8');
    await rename(temp, path);
  } catch (error) {
    try { fs.rmSync(temp, { force:true }); } catch {}
    throw error;
  }
  settings = next;
  return getSettings();
}
export async function saveOutput(source, fileName) {
  const folder = settings.downloadFolder;
  if (!folder) return '';
  const parts = parse(fileName);
  for (let index = 0; index < 10000; index++) {
    const suffix = index ? ' (' + (index + 1) + ')' : '';
    const target = join(folder, parts.name + suffix + parts.ext);
    try { await copyFile(source, target, fs.constants.COPYFILE_EXCL); return target; }
    catch (error) { if (error.code !== 'EEXIST') throw new Error('could not save to the configured download folder: ' + error.message); }
  }
  throw new Error('too many files with the same name in the download folder');
}
const candidates = [
  { id:'nvenc', label:'nvidia nvenc', codec:'h264_nvenc' },
  { id:'amf', label:'amd amf', codec:'h264_amf' },
  { id:'qsv', label:'intel quick sync', codec:'h264_qsv' }
];
let hardware;
export function detectHardware() {
  if (!hardware) hardware = (async () => {
    let gpuNames = [];
    try {
      const result = await run('nvidia-smi',['--query-gpu=name','--format=csv,noheader'],{windowsHide:true,timeout:5000});
      gpuNames = result.stdout.trim().split(/\r?\n/).filter(Boolean);
    } catch {}
    if (process.platform === 'win32') {
      try {
        const result = await run('powershell.exe',['-NoProfile','-NonInteractive','-Command','Get-CimInstance Win32_VideoController | Select-Object -ExpandProperty Name'],{windowsHide:true,timeout:8000});
        gpuNames = [...new Set([...gpuNames,...result.stdout.trim().split(/\r?\n/).filter(Boolean)])];
      } catch {}
    }
    const encoders = await Promise.all(candidates.map(async candidate => {
      try {
        await run('ffmpeg',['-hide_banner','-v','error','-f','lavfi','-i','color=size=640x360:rate=1:duration=1','-frames:v','1','-c:v',candidate.codec,'-f','null','-'],{windowsHide:true,timeout:15000});
        return { ...candidate, available:true };
      } catch { return { ...candidate, available:false }; }
    }));
    return { gpus:gpuNames, encoders };
  })();
  return hardware;
}
export async function chooseEncoder() {
  const config = getSettings();
  if (!config.hardwareAcceleration) return null;
  const { encoders } = await detectHardware();
  if (config.preferredEncoder !== 'auto') return encoders.find(e => e.id === config.preferredEncoder && e.available) || null;
  return encoders.find(e => e.available) || null;
}
