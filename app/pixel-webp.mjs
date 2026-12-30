import fs from 'node:fs';
import {mkdtemp,stat,rm} from 'node:fs/promises';
import {execFile} from 'node:child_process';
import {pipeline} from 'node:stream/promises';
import {promisify} from 'node:util';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
const run=promisify(execFile);
const python=process.env.CONVERTER_PYTHON||fileURLToPath(new URL(process.platform==='win32'?'./.local-ai/venv/Scripts/python.exe':'./.local-ai/venv/bin/python',import.meta.url));
const max=136*1024*1024;
const code=[
 'from PIL import Image',
 'import sys',
 'Image.MAX_IMAGE_PIXELS = 32_000_000',
 'with Image.open(sys.argv[1], formats=["PNG"] if sys.argv[3] == "encode" else ["JPEG","WEBP"]) as im:',
 '    assert im.width >= 1 and im.height >= 1 and im.width <= 8192 and im.height <= 8192 and im.width * im.height <= 32_000_000 and im.n_frames == 1, "invalid static png dimensions"',
 '    im.convert("RGBA").save(sys.argv[2], **(dict(format="WEBP", lossless=True, quality=80, method=4, exact=True) if sys.argv[3] == "encode" else dict(format="PNG")))',
].join('\n');
let active=0;
export const busyPixel=()=>active>0;
export async function pixelWebp(req,res,origin){
 const decode=req.url==='/api/pixel-decode';
 const reply=(status,msg)=>{if(!res.headersSent&&!res.destroyed){res.writeHead(status,{'Content-Type':'text/plain; charset=utf-8'});res.end(msg);}};
 if(req.method!=='POST'||req.headers.origin!==origin||req.headers['x-converter']!=='1'||!(decode?['image/jpeg','image/webp']:['image/png']).includes(req.headers['content-type']))return reply(403,'invalid webp export request');
 if(Number(req.headers['content-length'])>max)return reply(413,'image is too large');
 if(active>=2)return reply(429,'another webp export is running. try again in a moment');
 const end=new AbortController();
 const cancel=()=>{if(!res.writableEnded)end.abort();};
 res.on('close',cancel);active++;
 let dir;
 try{
  dir=await mkdtemp(join(tmpdir(),'converter-pixel-'));
  const src=join(dir,'image.png'),out=join(dir,decode?'decoded.png':'image.webp');
  let size=0;
  async function* bounded(){for await(const data of req){size+=data.length;if(size>max)throw new Error('image is too large');yield data;}}
  await pipeline(bounded(),fs.createWriteStream(src),{signal:end.signal});
  await run(python,['-c',code,src,out,decode?'decode':'encode'],{signal:end.signal,windowsHide:true,timeout:180000});
  res.writeHead(200,{'Content-Type':decode?'image/png':'image/webp','Content-Length':(await stat(out)).size,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});
  await pipeline(fs.createReadStream(out),res,{signal:end.signal});
 }catch(e){if(!end.signal.aborted)reply(e.code==='ENOENT'?503:422,e.code==='ENOENT'?'local webp encoder is not installed':(decode?'could not decode that still image. animated webp is not supported':'could not export this image as lossless webp'));}
 finally{active--;res.off('close',cancel);if(dir)await rm(dir,{recursive:true,force:true}).catch(()=>{});}
}