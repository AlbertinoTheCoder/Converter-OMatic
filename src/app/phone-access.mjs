import http from 'node:http';
import os from 'node:os';
import { randomBytes, randomInt, timingSafeEqual } from 'node:crypto';

const ttl = 12 * 60 * 60 * 1000;
const maxAttempts = 5;
const attemptWindow = 10 * 60 * 1000;
const sessions = new Map();
const attempts = new Map();
const code = String(randomInt(10000000, 100000000));
const interfaces = Object.values(os.networkInterfaces()).flat().filter(item => item && item.family === 'IPv4' && !item.internal && /^(10\.|192\.168\.|172\.(1[6-9]|2[0-9]|3[01])\.)/.test(item.address));
const network = interfaces.find(item => item.address.startsWith('192.168.0.') && item.netmask === '255.255.255.0');
let listener;
let state = network ? 'starting' : 'no private network found';
const toNumber = address => address.split('.').reduce((result, part) => ((result << 8) | Number(part)) >>> 0, 0);
function onSubnet(address) {
  const clean = address?.replace(/^::ffff:/, '');
  return !!clean && /^\d+\.\d+\.\d+\.\d+$/.test(clean) && (toNumber(clean) & toNumber(network.netmask)) === (toNumber(network.address) & toNumber(network.netmask));
}
function html(res, status, message = '') {
  const error = message ? '<p class="error">'+message+'</p>' : '';
  const body = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>converter o’matic</title><style>*{box-sizing:border-box}body{margin:0;background:#13141a;color:#f4f3f8;font:16px/1.5 system-ui,sans-serif;min-height:100vh;display:grid;place-items:center;padding:20px}main{width:min(420px,100%);background:#1d1f29;border:1px solid #393a49;border-radius:16px;padding:24px}h1{font-size:30px;letter-spacing:-.06em;line-height:1.1;margin:0 0 12px}h1 span{color:#c4ff72}p{color:#b9b8cb}label{display:block;font-weight:700;margin:22px 0 8px}input,button{font:inherit;width:100%;border-radius:9px;padding:12px}input{background:#13141a;color:white;border:1px solid #55576e}button{background:#c4ff72;color:#18210f;font-weight:800;border:0;margin-top:14px}.error{color:#ff9eaa}</style><main><h1>converter <span>o’matic</span></h1><p>enter the pairing code shown in settings on your pc.</p>${error}<form method="post" action="/pair"><label for="code">pairing code</label><input id="code" name="code" inputmode="numeric" pattern="[0-9]{8}" maxlength="8" autocomplete="one-time-code" required><button>connect</button></form></main></html>`;
  res.writeHead(status, {'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','X-Frame-Options':'DENY','Content-Security-Policy':"frame-ancestors 'none'"});
  res.end(body);
}
function authenticated(req) {
  const cookie = (req.headers.cookie || '').split(';').map(part => part.trim()).find(part => part.startsWith('converter_phone='));
  const session = cookie && sessions.get(cookie.slice('converter_phone='.length));
  if (!session) return null;
  if (session.expires < Date.now()) { sessions.delete(cookie.slice('converter_phone='.length)); return false; }
  return session.address === req.socket.remoteAddress ? session : null;
}
export function phoneInfo() {
  return {address:network ? 'http://'+network.address+':8789' : '', code:network ? code : '', state};
}
export function startPhoneGateway(backendPort, phonePort = 8789) {
  if (!network) return;
  const expectedHost = network.address + ':' + phonePort;
  const expectedOrigin = 'http://' + expectedHost;
  listener = http.createServer(async (req, res) => {
    res.setHeader('X-Frame-Options','DENY');
    res.setHeader('Cache-Control','no-store');
    if (!onSubnet(req.socket.remoteAddress) || req.headers.host !== expectedHost) {
      res.writeHead(403); return res.end('local network only');
    }
    if (typeof req.url !== 'string' || !req.url.startsWith('/') || req.url.startsWith('//') || req.url.includes('\\')) {
      res.writeHead(400);return res.end('invalid path');
    }
    const pathname = new URL(req.url, expectedOrigin).pathname;
    if (pathname !== req.url.split('?')[0]) {res.writeHead(400);return res.end('invalid path');}
    if (pathname === '/pair' && req.method === 'POST') {
      if (req.headers.origin !== expectedOrigin) {res.writeHead(403);return res.end('invalid origin');}
      const ip = req.socket.remoteAddress;
      let record = attempts.get(ip);
      if (!record || Date.now() - record.started > attemptWindow) record = {started:Date.now(), count:0};
      if (record.count >= maxAttempts) return html(res,429,'too many attempts. try again in 10 minutes.');
      let body = '';
      try {
        for await (const chunk of req) {
          body += chunk;
          if (body.length > 200) {res.writeHead(413);return res.end('request too large');}
        }
      } catch { return; }
      const entered = new URLSearchParams(body).get('code') || '';
      if (!/^\d{8}$/.test(entered) || !timingSafeEqual(Buffer.from(entered),Buffer.from(code))) {
        record.count++;
        attempts.set(ip, record);
        return html(res,403,'incorrect code. try again.');
      }
      attempts.delete(ip);
      const token = randomBytes(32).toString('hex');
      sessions.set(token,{address:ip,expires:Date.now()+ttl,jobs:new Set()});
      res.writeHead(303,{'Location':'/','Set-Cookie':'converter_phone='+token+'; HttpOnly; SameSite=Strict; Path=/; Max-Age=43200','Cache-Control':'no-store'});
      return res.end();
    }
    const session = authenticated(req);
    if (!session) {
      if (req.method === 'GET' && pathname === '/') return html(res,200);
      res.writeHead(401);return res.end('pair this device first');
    }
    const m = pathname.match(/^\/api\/jobs\/([0-9a-f-]{36})(?:\/(run|cancel|file|preview))?$/i);
    const owner = m && session.jobs.has(m[1]);
    const q = new URL(req.url, expectedOrigin).searchParams;
    const allowed = req.method === 'GET'
      ? ['/', '/favicon.ico', '/tab-icon-v2.png', '/word-finder/core.mjs', '/word-finder/ui.mjs', '/media-tools-ui.mjs','/code-translator-core.mjs','/code-translator-ui.mjs',"/pixel/ui.mjs","/pixel/core.mjs","/pixel/worker.js","/pixel/pako.js","/pixel/upng.js","/pixel/omggif.js","/pixel/xbr.mjs","/pixel/cleanedge.glsl","/sheet/ui.mjs","/sheet/core.mjs","/sheet/worker.js"].includes(pathname) || (pathname === '/download-progress' && /^[0-9a-f-]{36}$/i.test(q.get('id') || '')) || /^\/api\/word-finder\/media\/[0-9a-f-]{36}$/i.test(pathname) || (owner && (!m[2] || ['file','preview'].includes(m[2])))
      : req.method === 'POST' && req.headers.origin === expectedOrigin && (
          ['/api/pixel-decode','/api/pixel-webp','/api/jobs','/api/zip','/api/word-finder','/api/word-finder/local','/api/word-finder/preview','/mp3','/video','/presence','/leave'].includes(pathname) || (owner && ['run','cancel'].includes(m[2])));
    if (!allowed) {
      res.writeHead(403);return res.end('this action is not available on the phone');
    }
    // Keep sessions independent and keep PC-only settings and save operations local.
    if (req.method === 'POST' && (pathname === '/api/zip' || (owner && m[2] === 'run'))) {
      let raw = '';
      try {
        for await (const chunk of req) {
          raw += chunk;
          if (raw.length > 10_000) {res.writeHead(413);return res.end('request too large');}
        }
        raw=Buffer.from(raw).toString();
        const {ids,mode} = JSON.parse(raw);
        const checkIds = pathname === '/api/zip' || mode === 'merge';
        if (checkIds && (!Array.isArray(ids) || !ids.length || ids.length > 100 || ids.some(id => !session.jobs.has(id)))) {
          res.writeHead(403);return res.end('select your own completed files');
        }
      } catch {res.writeHead(400);return res.end('invalid zip request');}
      return relay(raw);
    }
    return relay(null);
    function relay(raw) {
    const headers = {...req.headers, host:'127.0.0.1:'+backendPort};
    delete headers.cookie;
    if (raw !== null) { delete headers['transfer-encoding']; headers['content-length'] = Buffer.byteLength(raw); }
    if (headers.origin) headers.origin = 'http://127.0.0.1:'+backendPort;
    const upstream = http.request({host:'127.0.0.1',port:backendPort,path:req.url,method:req.method,headers}, response => {
      const responseHeaders = {...response.headers};
      delete responseHeaders['x-saved-path'];
      if (pathname === '/api/jobs' && req.method === 'POST' && response.statusCode === 201) {
        const chunks=[];
        response.on('data', chunk => chunks.push(chunk));
        response.on('end', () => {
          const body=Buffer.concat(chunks);
          try { const row=JSON.parse(body); if (/^[0-9a-f-]{36}$/i.test(row.id)) session.jobs.add(row.id); } catch {}
          if (!res.destroyed) {res.writeHead(response.statusCode,responseHeaders);res.end(body);}
        });
        return;
      }
      res.writeHead(response.statusCode, responseHeaders);
      response.pipe(res);
    });
    upstream.on('error', () => {if (!res.headersSent) {res.writeHead(502);res.end('converter is not running');} else res.destroy();});
    res.on('close', () => {if (!res.writableEnded) upstream.destroy();});
    if (raw === null) req.pipe(upstream); else upstream.end(raw);
    }
  });
  listener.on('error', error => {state = 'phone access unavailable: '+error.message;});
  listener.listen(phonePort, network.address, () => {state = 'ready';});
}
export function stopPhoneGateway() { if (listener?.listening) listener.close(); }
