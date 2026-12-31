param([Parameter(Mandatory)][string]$Version,[Parameter(Mandatory)][string]$ComponentManifest,[Parameter(Mandatory)][string]$OutDir,[Parameter(Mandatory)][string]$Notes)
$ErrorActionPreference='Stop'
if($Version -notmatch '^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$'){throw 'Use a stable version such as 1.0.0.'}
$root=$PSScriptRoot;$assets=[IO.Path]::GetFullPath($OutDir,(Get-Location).ProviderPath);$source=[IO.Path]::GetFullPath($ComponentManifest,(Get-Location).ProviderPath);$notesPath=[IO.Path]::GetFullPath($Notes,(Get-Location).ProviderPath)
New-Item -ItemType Directory -Path $assets -Force | Out-Null
$allowed='ai-media-worker.py','ai-media.mjs','code-translator-core.mjs','code-translator-ui.mjs','converter.ico','tab-icon-v2.png','download-info.mjs','hardware.mjs','index.html','media-tools-ui.mjs','media-tools.mjs','phone-access.mjs','pixel-cleanedge.glsl','pixel-core.mjs','pixel-omggif.js','pixel-pako-license.txt','pixel-pako.js','pixel-ui.mjs','pixel-upng-license.txt','pixel-upng.js','pixel-webp.mjs','pixel-worker.js','pixel-xbr-license.txt','pixel-xbr-source.txt','release-support.mjs','release-ui.mjs','server.mjs','sheet-core.mjs','sheet-ui.mjs','sheet-worker.js','toolbox.mjs','word-finder-core.mjs','word-finder-local.mjs','word-finder-local-worker.py','word-finder-social.mjs','word-finder-transcribe.py','word-finder-ui.mjs','word-finder.mjs','workflow-core.mjs','workflow-server.mjs','workflow-ui.mjs'
$name="Converter-OMatic-$Version-windows-x64.zip";$dst=Join-Path $assets $name
if(Test-Path -LiteralPath $dst){throw 'Use a fresh output directory for each rebuild.'}
Add-Type -AssemblyName System.IO.Compression.FileSystem
$archive=[IO.Compression.ZipFile]::Open($dst,[IO.Compression.ZipArchiveMode]::Create)
$expanded=0
try{
 foreach($name0 in $allowed){
  $file=Get-Item -LiteralPath (Join-Path (Join-Path $root 'app') $name0)
  if($file.Attributes -band [IO.FileAttributes]::ReparsePoint){throw 'Package files must not be links.'}
  [IO.Compression.ZipFileExtensions]::CreateEntryFromFile($archive,$file.FullName,$name0,[IO.Compression.CompressionLevel]::Optimal)|Out-Null
  $expanded+=$file.Length
 }
 foreach($entry in @(@{File='release-public-key.pem';Target='release-public-key.pem'},@{File='components\THIRD-PARTY-NOTICES.md';Target='THIRD-PARTY-NOTICES.md'})){
  [IO.Compression.ZipFileExtensions]::CreateEntryFromFile($archive,(Join-Path $root $entry.File),$entry.Target,[IO.Compression.CompressionLevel]::Optimal)|Out-Null
 }
}finally{$archive.Dispose()}
$list=Get-Content -LiteralPath $source -Raw|ConvertFrom-Json
if($list -isnot [array] -and $list.PSObject.Properties["components"]){$list=$list.components}
foreach($c in $list){
 if(!$c.url) {
   if($c.asset -notmatch '^[A-Za-z0-9._-]+$'){throw 'Unsafe asset name.'}
   $local=Join-Path (Split-Path $source -Parent) $c.asset
   if((Get-FileHash -LiteralPath $local).Hash.ToLowerInvariant() -ne $c.sha256){throw 'Component ZIP verification failed.'}
   $new=Join-Path $assets $c.asset
   if($local -ne $new){Copy-Item -LiteralPath $local -Destination $new}
 }
}
$components=@(@{id='app';kind='zip';asset=$name;sha256=(Get-FileHash -LiteralPath $dst).Hash.ToLowerInvariant();size=(Get-Item -LiteralPath $dst).Length;expandedSize=$expanded+262144})+@($list)
$p=Join-Path $assets 'components-to-sign.json'
[IO.File]::WriteAllText($p,(@{components=$components}|ConvertTo-Json -Depth 10),[Text.UTF8Encoding]::new($false))
Push-Location $root
try {
 node sign-release.mjs sign $p $Version $notesPath $assets
 if($LASTEXITCODE){throw 'could not sign package'}
 node installer/build-bootstrap.mjs release-public-key.pem (Join-Path $assets 'Install.ps1')
 if($LASTEXITCODE){throw 'could not build installer'}
}finally{Pop-Location}
Write-Output "Release bundle staged in $assets"