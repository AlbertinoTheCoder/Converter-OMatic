import {createHash,createPrivateKey,createPublicKey,generateKeyPairSync,sign} from 'node:crypto';
import {createReadStream} from 'node:fs';
import {readFile,mkdir,writeFile,stat} from 'node:fs/promises';
import {resolve,join,basename} from 'node:path';
import {spawnSync} from 'node:child_process';
const here=process.cwd();
const stableOwner='AlbertinoTheCoder/Converter-OMatic';
const pkFile=join(here,'release-public-key.pem');
const paramsFile=join(here,'release-public-key.json');
const signingDir=join(process.env.LOCALAPPDATA||here,'ConverterOMatic-ReleaseSigner');
const safe=join(signingDir,'signing-key.dpapi');
const protect="Add-Type -AssemblyName System.Security; [Console]::InputEncoding=[Text.Encoding]::UTF8; $key=[Console]::In.ReadToEnd(); if (!$key) { exit 1 }; $s=ConvertTo-SecureString $key -AsPlainText -Force; ConvertFrom-SecureString $s";
const unprotect="$s=Get-Content -LiteralPath $env:COM_SIGNER_FILE | ConvertTo-SecureString; $b=[Runtime.InteropServices.Marshal]::SecureStringToBSTR($s); try {[Console]::Out.Write([Runtime.InteropServices.Marshal]::PtrToStringBSTR($b))} finally {[Runtime.InteropServices.Marshal]::ZeroFreeBSTR($b)}";
function ps(command,input){const exe=process.env.CONVERTER_SIGN_POWERSHELL||'pwsh.exe';const x=spawnSync(exe,['-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(command,'utf16le').toString('base64')],{input,encoding:'utf8',windowsHide:true,env:{...process.env,COM_SIGNER_FILE:safe}});if(x.status!==0)throw Error('Windows key protection failed');return x.stdout;}
const privateKey=()=>createPrivateKey(process.env.RELEASE_SIGNING_KEY||ps(unprotect));
const b64=v=>Buffer.from(v,'base64url').toString('base64');
const digest=async p=>{const h=createHash('sha256');for await(const c of createReadStream(p))h.update(c);return h.digest('hex');};
const checksum=async p=>({asset:basename(p),sha256:await digest(p),size:(await stat(p)).size});
const merge=async(filename,version,notes,out)=>{
 const obj=JSON.parse((await readFile(filename,'utf8')).replace(/^\uFEFF/,''));
 const components=Array.isArray(obj)?obj:obj.components;
 if(!/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(version))throw Error('expected a stable semver version');
 if(!Array.isArray(components)||new Set(components.map(c=>c.id)).size!==components.length)throw Error('invalid component list');
 const required=['app','node','ffmpeg','python','models','ytdlp','uvr','pyav'];
 if(required.some(id=>!components.some(c=>c.id===id)))throw Error('manifest missing required component');
 for(const c of components){
  if(!required.includes(c.id)||!/^[a-zA-Z0-9._-]+$/.test(c.asset)||!['zip','file'].includes(c.kind)||!/^[0-9a-f]{64}$/.test(c.sha256)||!Number.isSafeInteger(c.size)||c.size<=0)throw Error('invalid manifest component');
  if(!c.url){const z=await checksum(join(out,c.asset));if(z.sha256!==c.sha256||z.size!==c.size)throw Error('local component changed after hashing');}
 }
 const key=privateKey(),pub=createPublicKey(key).export({format:'der',type:'spki'});
 const pinned=createPublicKey(await readFile(pkFile)).export({format:'der',type:'spki'});
 if(!pub.equals(pinned))throw Error('release signing key does not match the pinned public key');
 const bytes=Buffer.from(JSON.stringify({schema:1,version,notes,components},null,2)+'\n');
 await writeFile(join(out,'manifest.json'),bytes);
 await writeFile(join(out,'manifest.sig'),sign('RSA-SHA256',bytes,key).toString('base64')+'\n');
 await writeFile(join(out,'SHA256SUMS.txt'),components.map(x=>x.sha256+'  '+x.asset).join('\n')+'\n'+await digest(join(out,'manifest.json'))+'  manifest.json\n');
};
const cmd=process.argv[2];
if(cmd==='key'){
 await mkdir(signingDir,{recursive:true});
 let exists=true;try{await stat(safe);}catch(e){if(e.code!=='ENOENT')throw e;exists=false;}
 let key;
 if(exists)key=privateKey();
 else {
  key=generateKeyPairSync('rsa',{modulusLength:3072}).privateKey;
  const encrypted=ps(protect,key.export({format:'pem',type:'pkcs8'})).trim();
  if(encrypted.length<128)throw Error('protected signing key was not created');
  await writeFile(safe,encrypted,{flag:'wx'});
 }
 const pub=createPublicKey(key),jwk=pub.export({format:'jwk'});
 await writeFile(pkFile,pub.export({format:'pem',type:'spki'}));await writeFile(paramsFile,JSON.stringify({modulus:b64(jwk.n),exponent:b64(jwk.e)}));
 console.log('public release key fingerprint:',await digest(pkFile));
}else if(cmd==='sign'){
 const [file,v,notes,out]=process.argv.slice(3);
 await merge(resolve(file),v,await readFile(notes,'utf8'),resolve(out));
 console.log('signed manifest and SHA-256 checksums generated');
}else if(cmd==='workflow-secret'){
 const repo=process.argv[3]||'AlbertinoTheCoder/Converter-OMatic';
 const check=spawnSync('gh',['api','repos/'+repo,'--jq','.id'],{encoding:'utf8',windowsHide:true});
 if(check.status!==0||check.stdout.trim()!=='1491839065')throw Error('unified release repository identity was not verified');
 const key=privateKey();
 const pinned=createPublicKey(await readFile(pkFile)).export({format:'der',type:'spki'});
 if(!createPublicKey(key).export({format:'der',type:'spki'}).equals(pinned))throw Error('signing key does not match pinned public key');
 const r=spawnSync('gh',['secret','set','RELEASE_SIGNING_KEY','--repo',repo],{input:key.export({format:'pem',type:'pkcs8'}),encoding:'utf8',windowsHide:true});
 if(r.status!==0)throw Error('could not set encrypted repository signing secret');
 console.log('release signing secret stored in verified repository');
}else if(cmd==='bootstrap-line'){
 const file=resolve(process.argv[3]),tag=process.argv[4]||'v1.0.0',name=basename(file);
 if(!/^v\d+\.\d+\.\d+$/.test(tag)||!/^[A-Za-z0-9._-]+\.ps1$/.test(name))throw Error('invalid bootstrap artifact');
 const h=await digest(file);
 console.log("$p=Join-Path $env:TEMP ('converter-omatic-'+[guid]::NewGuid()+'.ps1'); Invoke-WebRequest -UseBasicParsing 'https://github.com/"+stableOwner+"/releases/download/"+tag+"/"+name+"' -OutFile $p; if((Get-FileHash -LiteralPath $p -Algorithm SHA256).Hash -ne '"+h.toUpperCase()+"'){throw 'Installer checksum mismatch'}; & ([ScriptBlock]::Create([IO.File]::ReadAllText($p))) -BootstrapPath $p; if(Test-Path -LiteralPath $p){Remove-Item -LiteralPath $p}");
}else throw Error('use key, sign, workflow-secret or bootstrap-line');