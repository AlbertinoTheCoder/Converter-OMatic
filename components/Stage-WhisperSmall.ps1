param([Parameter(Mandatory)][string]$ComponentDir,[string]$ModelSource)
$ErrorActionPreference='Stop'
$root=(Get-Item -LiteralPath $ComponentDir).FullName
$lockPath=Join-Path $root 'component-lock.json'
$lock=Get-Content -LiteralPath $lockPath -Raw | ConvertFrom-Json
$model=@($lock.components | Where-Object id -eq 'models')
if ($model.Count -ne 1 -or $model[0].asset -ne 'converter-models-v1.zip') {throw 'Expected the locked baseline models ZIP.'}
$model=$model[0]
$baseline=Join-Path $root $model.asset
if ((Get-FileHash -LiteralPath $baseline).Hash.ToLowerInvariant() -ne $model.sha256) {throw 'Baseline models ZIP hash mismatch.'}
$revision='536b0662742c02347bc0e980a01041f333bce120'
$files=[ordered]@{
 'config.json'='b55496ac7940a7ae47d2c01eab40edfd8701feec1229d9cce3b40014383fb828'
 'model.bin'='3e305921506d8872816023e4c273e75d2419fb89b24da97b4fe7bce14170d671'
 'tokenizer.json'='fb7b63191e9bb045082c79fd742a3106a12c99513ab30df4a0d47fa6cb6fd0ab'
 'vocabulary.txt'='34ce3fe1c5041027b3f8d42912270993f986dbc4bb34cf27f951e34a1e453913'
}
$stage=Join-Path $root 'whisper-small-pinned'
if (!$ModelSource) {
 [void](New-Item -ItemType Directory -Path $stage)
 foreach($name in $files.Keys) {
  $url="https://huggingface.co/Systran/faster-whisper-small/resolve/$revision/$name"
  Invoke-WebRequest -UseBasicParsing -Uri $url -TimeoutSec 300 -OutFile (Join-Path $stage $name)
 }
 $ModelSource=$stage
}
foreach($name in $files.Keys){
 if((Get-FileHash -LiteralPath (Join-Path $ModelSource $name)).Hash.ToLowerInvariant() -ne $files[$name]){throw "Whisper Small file hash mismatch: $name"}
}
Add-Type -AssemblyName System.IO.Compression.FileSystem
$asset='converter-models-v2.zip'
$out=Join-Path $root $asset
if(Test-Path -LiteralPath $out){throw 'Use a fresh staging directory.'}
$old=[IO.Compression.ZipFile]::OpenRead($baseline)
$new=[IO.Compression.ZipFile]::Open($out,[IO.Compression.ZipArchiveMode]::Create)
$stamp=[DateTimeOffset]::new(2026,1,1,0,0,0,[TimeSpan]::Zero)
[long]$expanded=0
function Add-Stream([string]$entryName,$source) {
 $e=$new.CreateEntry($entryName,[IO.Compression.CompressionLevel]::NoCompression)
 $e.LastWriteTime=$stamp
 $dest=$e.Open()
 try {$source.CopyTo($dest)} finally {$dest.Dispose()}
}
try {
 foreach($entry in $old.Entries){
  $n=$entry.FullName.Replace('\','/')
  if(!$entry.Name -or $n.StartsWith('whisper/',[StringComparison]::OrdinalIgnoreCase)){continue}
  if($n -match '(^/|(^|/)\.\.?(/|$)|:)'){throw 'Invalid baseline models entry.'}
  $src=$entry.Open()
  try {Add-Stream $n $src}finally{$src.Dispose()}
  $expanded+=$entry.Length
 }
 foreach($name in $files.Keys) {
  $src=[IO.File]::OpenRead((Join-Path $ModelSource $name))
  try {$expanded+=$src.Length;Add-Stream ('whisper/'+$name) $src}finally{$src.Dispose()}
 }
 $license=[IO.File]::OpenRead((Join-Path $PSScriptRoot 'WHISPER-MIT.txt'))
 try {$expanded+=$license.Length;Add-Stream 'whisper/LICENSE.txt' $license} finally{$license.Dispose()}
}finally{$new.Dispose();$old.Dispose()}
$model.asset=$asset
$model.sha256=(Get-FileHash -LiteralPath $out).Hash.ToLowerInvariant()
$model.size=(Get-Item -LiteralPath $out).Length
$model.expandedSize=$expanded
[IO.File]::WriteAllText($lockPath,($lock|ConvertTo-Json -Depth 10),[Text.UTF8Encoding]::new($false))
Write-Output ("Staged Whisper Small and preserved existing image models: {0} bytes, SHA-256 {1}" -f $model.size,$model.sha256)
