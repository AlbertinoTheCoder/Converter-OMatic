import { readFile,writeFile } from 'node:fs/promises';
import { createPublicKey } from 'node:crypto';
import { fileURLToPath } from 'node:url';
export function makeBootstrap(template, publicKey, {fixture=false}={}) {
  const key=createPublicKey(publicKey).export({format:'jwk'});
  if(key.kty!=='RSA'||!key.n||!key.e||Buffer.from(key.n,'base64url').length<256) throw Error('Use an RSA public key of at least 2048 bits.');
  return template
    .replace('__CONVERTER_RSA_MODULUS__',Buffer.from(key.n,'base64url').toString('base64'))
    .replace('__CONVERTER_RSA_EXPONENT__',Buffer.from(key.e,'base64url').toString('base64'))
    .replace('__CONVERTER_TEST_FEED__',fixture?'enabled':'disabled');
}
if(process.argv[1]===fileURLToPath(import.meta.url)) {
  const [, ,key,out,flag]=process.argv;
  if(!key||!out||(flag&&flag!=='--fixture'))throw Error('usage: node build-bootstrap.mjs RELEASE_PUBLIC.pem Install.ps1 [--fixture]');
  const source=await readFile(new URL('./Install.template.ps1',import.meta.url),'utf8');
  await writeFile(out,makeBootstrap(source,await readFile(key),{fixture:flag==='--fixture'}),{encoding:'utf8',flag:'wx'});
}
