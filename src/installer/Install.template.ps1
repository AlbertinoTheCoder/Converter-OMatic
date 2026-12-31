[CmdletBinding()]
param(
  [ValidateSet('Install','Update','Launch','Cancel','Uninstall')][string]$Mode='Install',
  [string]$InstallRoot=(Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) 'ConverterOMatic'),
  [string]$BootstrapPath=$PSCommandPath,
  [string]$FeedUrl,
  [switch]$IncludePrerelease,
  [switch]$NoBrowser,
  [switch]$NoShortcut
)
Set-StrictMode -Version 2
$ErrorActionPreference='Stop'
[Net.ServicePointManager]::SecurityProtocol=[Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem
$utf8=New-Object System.Text.UTF8Encoding($false)
$repo='AlbertinoTheCoder/Converter-OMatic'
$defaultFeed='https://api.github.com/repos/'+$repo+'/releases/latest'
$testAllowed='__CONVERTER_TEST_FEED__' -eq 'enabled'
$keyN='__CONVERTER_RSA_MODULUS__'
$keyE='__CONVERTER_RSA_EXPONENT__'
$required=@('app','node','ffmpeg','python','models','ytdlp','uvr','pyav')
[AppContext]::SetSwitch('Switch.System.IO.UseLegacyPathHandling',$false)
[AppContext]::SetSwitch('Switch.System.IO.BlockLongPaths',$false)
$Root=[IO.Path]::GetFullPath($InstallRoot).TrimEnd('\')
if($Root.Length -lt 7 -or $Root -eq [IO.Path]::GetPathRoot($Root).TrimEnd('\')){throw 'Invalid Converter O''Matic installation location.'}
$state=Join-Path $Root 'state'
$current=Join-Path $Root 'current.json'
$backend=Join-Path $state 'backend.json'
$progressFile=Join-Path $state 'update.json'
$cancelFile=Join-Path $state 'update.cancel'
$ownerFile=Join-Path $Root 'install-owner.json'
$updater=Join-Path $Root 'Update.ps1'
$script:targetVersion=''
$script:cancellable=$true
$script:phase=''
$script:lastStatus=[datetime]::MinValue
$script:doneBytes=[long]0
$script:totalBytes=[long]0
$script:message=''
$script:pendingDir=$null
$script:attemptedSwap=$false
$script:testFeed=$false
$script:appUrl=''
$script:manifest=$null
$script:httpUserAgent='ConverterOMatic-WindowsInstaller/1.0'
function Value($Object,[string]$Name,$Default=$null){
  if($null -eq $Object){return $Default}
  if($Object -is [Collections.IDictionary]){if($Object.Contains($Name)){return $Object[$Name]};return $Default}
  $p=$Object.PSObject.Properties[$Name];if($null -eq $p){return $Default};return $p.Value
}
function Native-IOPath([string]$Path) {
  if($Path.Length -lt 240 -or $Path.StartsWith('\\?\')){return $Path}
  if($Path.StartsWith('\\')){return '\\?\UNC\'+$Path.Substring(2)}
  return '\\?\'+$Path
}
function Ensure-Directory([string]$Path){[IO.Directory]::CreateDirectory((Native-IOPath $Path)) | Out-Null}
function Atomic-Text([string]$Path,[string]$Text){
  Ensure-Directory ([IO.Path]::GetDirectoryName($Path))
  $p=$Path+'.'+[guid]::NewGuid().ToString('N')+'.tmp'
  try{
    [IO.File]::WriteAllText($p,$Text,$utf8)
    if([IO.File]::Exists($Path)){$prior=$p+'.bak';try{[IO.File]::Replace($p,$Path,$prior,$true)}finally{if([IO.File]::Exists($prior)){[IO.File]::Delete($prior)}}}
    else{[IO.File]::Move($p,$Path)}
  }finally{if([IO.File]::Exists($p)){[IO.File]::Delete($p)}}
}
function Json-Write($Path,$Value){Atomic-Text $Path ($Value | ConvertTo-Json -Depth 10 -Compress)}
function Json-Read($Path){if([IO.File]::Exists($Path)){return [IO.File]::ReadAllText($Path,$utf8) | ConvertFrom-Json};return $null}
function Status([string]$Phase,[string]$Message,[long]$Speed=0,[switch]$Quiet){
  if($Quiet -and ([datetime]::UtcNow-$script:lastStatus).TotalMilliseconds -lt 350){return}
  $script:lastStatus=[datetime]::UtcNow
  $script:phase=$Phase;$script:message=$Message
  $pct=if($script:totalBytes -gt 0){[int][Math]::Min(100,[Math]::Floor(100.0*$script:doneBytes/$script:totalBytes))}else{$null}
  Json-Write $progressFile ([ordered]@{
    stage=$Phase;version=$script:targetVersion;bytes=$script:doneBytes;total=$script:totalBytes;speed=$Speed
    percent=$pct;cancellable=($script:cancellable -and $Phase -notin @('complete','cancelled','error'));message=$Message

    success=if($Phase -eq 'complete'){$true}elseif($Phase -eq 'error'){$false}else{$null}
  })
  if($Mode -eq 'Install'){
    if($Phase -eq 'downloading'){if($null -ne $pct){Write-Progress -Activity "Converter O'Matic" -Status $Message -PercentComplete $pct}}
    elseif($Phase -in @('complete','error','cancelled')){Write-Progress -Activity "Converter O'Matic" -Completed;Write-Host $Message}
    else{Write-Host $Message}
  }
}
function Cancel-Check{if($script:cancellable -and [IO.File]::Exists($cancelFile)){throw (New-Object OperationCanceledException('Update cancelled. The installed version was not changed.'))}}
function Eligible-Path([string]$Relative){
  if([string]::IsNullOrWhiteSpace($Relative) -or $Relative.Length -gt 350 -or $Relative.StartsWith('/') -or $Relative.StartsWith('\') -or $Relative -match '[:<>|?*"\x00-\x1f]'){throw 'Invalid path inside release package.'}
  foreach($segment in ($Relative -replace '\\','/' -split '/')){
    if(!$segment -or $segment -in @('.','..') -or $segment.EndsWith('.') -or $segment.EndsWith(' ') -or $segment -match '^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(\.|$)'){throw 'Unsafe path inside release package.'}
  }
}
function Within([string]$Base,[string]$Relative){
  Eligible-Path $Relative
  $baseFull=[IO.Path]::GetFullPath($Base).TrimEnd('\')+'\'
  $full=[IO.Path]::GetFullPath([IO.Path]::Combine($Base,($Relative -replace '/','\')))
  if(!$full.StartsWith($baseFull,[StringComparison]::OrdinalIgnoreCase)){throw 'Release path escapes its component.'}
  return $full
}
function Existing-Component($Part){
  $id=[string](Value $Part 'id');$hash=[string](Value $Part 'sha256')
  if($id -notin $required -or $hash -notmatch '^[a-f0-9]{64}$'){throw 'Installed component index is invalid.'}
  return Within $Root ('components/'+$id+'/'+$hash)
}
function For-Component($Manifest,[string]$Id){
  $one=@((Value $Manifest 'components' @()) | Where-Object {(Value $_ 'id') -eq $Id})
  if($one.Count -ne 1){throw ('Missing release component: '+$Id)}
  return $one[0]
}
function Effective-Entry($Part,[string]$Expected=''){
  $base=Existing-Component $Part
  $entry=[string](Value $Part 'entry' $Expected)
  if($entry){return Within $base $entry}
  if((Value $Part 'kind') -eq 'file'){return Within $base ([string](Value $Part 'asset'))}
  return $base
}
function Check-ComponentSet($Manifest){
  $expected=@{
    app='server.mjs';node='node.exe';python='python.exe';models='';ffmpeg='';ytdlp='';uvr='';pyav='';
  }
  $out=@{}
  foreach($id in $required){
    $part=For-Component $Manifest $id
    $base=Existing-Component $part
    if(![IO.File]::Exists((Join-Path $base '.converter-complete'))){throw ('Release component is called missing or incomplete: '+$id)}
    $out[$id]=Effective-Entry $part $expected[$id]
    if(!(Test-Path -LiteralPath $out[$id])){throw ('Missing file in '+$id)}
  }
  foreach($file in @('ffmpeg.exe','ffprobe.exe')){
    if(![IO.File]::Exists((Join-Path $out.ffmpeg $file))){throw ('Runtime file missing: '+$file)}
  }
  return $out
}
function Version-Parts([string]$Text){
  $m=[regex]::Match($Text,'^(?:v)?(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$')
  if(!$m.Success){throw ('Invalid release version: '+$Text)}
  $pre=$m.Groups[4].Value
  foreach($v in ($pre -split '\.')){if($v -match '^0[0-9]+$'){throw ('Invalid release version: '+$Text)}}
  return @{major=$m.Groups[1].Value;minor=$m.Groups[2].Value;patch=$m.Groups[3].Value;pre=$pre}
}

function Verify-Number([string]$A,[string]$B){
  if($A.Length -ne $B.Length){return [Math]::Sign($A.Length-$B.Length)}
  return [Math]::Sign([string]::CompareOrdinal($A,$B))
}
function Compare-Version([string]$A,[string]$B){
  $a0=Version-Parts $A;$b0=Version-Parts $B
  foreach($key in @('major','minor','patch')){$c=Verify-Number $a0[$key] $b0[$key];if($c){return $c}}
  if(!$a0.pre -and !$b0.pre){return 0}
  if(!$a0.pre){return 1};if(!$b0.pre){return -1}
  $aa=$a0.pre -split '\.';$bb=$b0.pre -split '\.'
  for($i=0;$i -lt [Math]::Min($aa.Count,$bb.Count);$i++){
    $an=$aa[$i] -match '^[0-9]+$';$bn=$bb[$i] -match '^[0-9]+$'
    $cmp=if($an -and $bn){Verify-Number $aa[$i] $bb[$i]}elseif($an){-1}elseif($bn){1}else{[Math]::Sign([string]::CompareOrdinal($aa[$i],$bb[$i]))}
    if($cmp){return $cmp}
  }
  return [Math]::Sign($aa.Count-$bb.Count)
}
function Allowed-Remote([uri]$Uri){
  if(!$Uri.IsAbsoluteUri -or $Uri.UserInfo -or $Uri.Fragment){throw 'Invalid release download address.'}
  if($script:testFeed -and $Uri.Scheme -eq 'http' -and [string]::Equals($Uri.Host,'127.0.0.1',[StringComparison]::Ordinal)){return}
  $hosts=@('api.github.com','github.com','release-assets.githubusercontent.com','objects.githubusercontent.com','www.gyan.dev','gyan.dev','nodejs.org','www.python.org','files.pythonhosted.org','pypi.org','huggingface.co')
  if($Uri.Scheme -ne 'https' -or $Uri.Port -ne 443 -or $Uri.IdnHost -notin $hosts){throw ('Unapproved release download host: '+$Uri.Host)}
}
function Open-Response([uri]$Uri){
  for($try=0;$try -lt 7;$try++){
    Cancel-Check
    Allowed-Remote $Uri
    $req=[Net.HttpWebRequest]::Create($Uri)
    $req.AllowAutoRedirect=$false;$req.Timeout=15000;$req.ReadWriteTimeout=15000
    $req.UserAgent=$script:httpUserAgent;$req.Accept='application/vnd.github+json, application/octet-stream, */*'
    $res=$req.GetResponse()
    $code=[int]$res.StatusCode
    if($code -in @(301,302,303,307,308)){
      try{$Uri=New-Object uri($Uri,[string]$res.Headers['Location'])}finally{$res.Dispose()}
      continue
    }
    if($code -ne 200){$res.Dispose();throw ('Download returned HTTP '+$code)}
    return $res
  }
  throw 'Too many download redirects.'
}
function Fetch-Bytes([uri]$Uri,[int]$Limit=1500000){
  $res=Open-Response $Uri
  $stream=$null;$buffer=$null
  try{
    if($res.ContentLength -gt $Limit){throw 'Release metadata is bigger than expected.'}
    $stream=$res.GetResponseStream()
    $buffer=New-Object IO.MemoryStream
    $data=New-Object byte[] 16384
    while(($n=$stream.Read($data,0,$data.Length)) -gt 0){
      Cancel-Check
      if($buffer.Length+$n -gt $Limit){throw 'Release metadata is bigger than expected.'}
      $buffer.Write($data,0,$n)
    }
    return ,($buffer.ToArray())
  }finally{if($stream){$stream.Dispose()};if($buffer){$buffer.Dispose()};$res.Dispose()}
}
function Assets-One($Release,[string]$Name){
  $all=@((Value $Release 'assets' @()) | Where-Object {(Value $_ 'name') -ceq $Name})
  if($all.Count -ne 1){throw ('Release asset missing: '+$Name)}
  $url=[uri](Value $all[0] 'browser_download_url' '')
  Allowed-Remote $url
  if(!$script:testFeed -and ($url.Host -ne 'github.com' -or !$url.AbsolutePath.StartsWith('/'+$repo+'/releases/download/',[StringComparison]::OrdinalIgnoreCase))){throw 'A release asset points outside the approved repository.'}
  return $url
}
function Read-VerifiedManifest([string]$Url,[bool]$Preview){
  $json=Fetch-Bytes ([uri]$Url)
  $feed=$utf8.GetString($json) | ConvertFrom-Json
  if($Preview -and $feed -is [array]){
    $rel=$null

    foreach($r in $feed){
      if((Value $r 'draft' $true)){continue}
      try{[void](Version-Parts ([string](Value $r 'tag_name' '')))}catch{continue}
      if($null -eq $rel -or (Compare-Version ([string](Value $r 'tag_name')) ([string](Value $rel 'tag_name'))) -gt 0){$rel=$r}
    }
    if(!$rel){throw 'There is no released build on this channel.'}
  }else{$rel=$feed}
  if((Value $rel 'draft' $true) -or ((Value $rel 'prerelease' $false) -and !$Preview)){throw 'There is no stable build on this channel.'}
  $manifestBytes=Fetch-Bytes (Assets-One $rel 'manifest.json') 1000000
  [byte[]]$sig=[Convert]::FromBase64String($utf8.GetString((Fetch-Bytes (Assets-One $rel 'manifest.sig') 16000)).Trim())
  if($keyN.StartsWith('__')){throw 'This bootstrap does not have a pinned release signing key.'}
  $rp=New-Object Security.Cryptography.RSAParameters
  $rp.Modulus=[Convert]::FromBase64String($keyN);$rp.Exponent=[Convert]::FromBase64String($keyE)
  $key=New-Object Security.Cryptography.RSACryptoServiceProvider
  try{
    $key.PersistKeyInCsp=$false;$key.ImportParameters($rp)
    $oid=[Security.Cryptography.CryptoConfig]::MapNameToOID('SHA256')
    if(!$key.VerifyData($manifestBytes,$oid,$sig)){throw 'Release signature verification failed. Nothing was installed.'}
  }finally{$key.Dispose()}
  $m=$utf8.GetString($manifestBytes) | ConvertFrom-Json
  if((Value $m 'schema') -ne 1 -or (Compare-Version ([string](Value $rel 'tag_name')) ([string](Value $m 'version'))) -ne 0){throw 'Release version or manifest format does not match.'}
  $vp=Version-Parts ([string](Value $m 'version'))
  if($vp.pre -and !$Preview){throw 'Prerelease skipped.'}
  $parts=@(Value $m 'components' @())
  if($parts.Count -ne $required.Count){throw 'The signed release is missing a component.'}
  foreach($id in $required){
    $c=For-Component $m $id
    [void](Existing-Component $c)
    $asset=[string](Value $c 'asset' '')
    if($asset -notmatch '^[A-Za-z0-9][A-Za-z0-9._-]{0,135}$'){throw 'Invalid signed asset name.'}
    if((Value $c 'kind') -notin @('zip','file')){throw 'Unsupported release component type.'}
    $size0=Value $c 'size' 0
    if($size0 -isnot [int] -and $size0 -isnot [long]){throw 'Invalid signed component size.'}
    $size=[long]$size0
    $expanded=[long](Value $c 'expandedSize' 0)
    if($size -lt 1 -or $size -gt 2GB -or $expanded -lt 0 -or $expanded -gt 8GB){throw 'Unexpected component size.'}
    $entry=[string](Value $c 'entry' '')
    if($entry){Eligible-Path $entry}
    $direct=Value $c 'url'
    if($direct){Allowed-Remote ([uri]$direct)}
    else{[void](Assets-One $rel $asset)}
  }
  return @{manifest=$m;release=$rel}
}
function Assert-Free([long]$Required){
  $drive=New-Object IO.DriveInfo ([IO.Path]::GetPathRoot($Root))
  if($drive.AvailableFreeSpace -lt $Required){throw ("Not enough disk space. Free {0:N1} GB and retry." -f ($Required/1GB))}
}
function File-Sha256([string]$Path){
  $algorithm=[Security.Cryptography.SHA256]::Create()
  $file=[IO.File]::OpenRead($Path)
  try{return [BitConverter]::ToString($algorithm.ComputeHash($file)).Replace('-','')}
  finally{$file.Dispose();$algorithm.Dispose()}
}
function Download-Part($Part,$Release,[string]$Path){
  $url=Value $Part 'url'
  if(!$url){$url=Assets-One $Release ([string](Value $Part 'asset'))}
  $name=[string](Value $Part 'id')
  $size=[long](Value $Part 'size')
  $res=Open-Response ([uri]$url)
  $stream=$null;$out=$null
  $watch=[Diagnostics.Stopwatch]::StartNew()
  $downloaded=[long]0
  try{
    if($res.ContentLength -ge 0 -and $res.ContentLength -ne $size){throw ('Size mismatch downloading '+$name)}
    $stream=$res.GetResponseStream();$out=[IO.File]::Open($Path,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None)
    $buf=New-Object byte[] 131072

    while(($n=$stream.Read($buf,0,$buf.Length)) -gt 0){
      Cancel-Check
      $downloaded+=$n
      if($downloaded -gt $size){throw ('Download exceeded signed size: '+$name)}
      $out.Write($buf,0,$n)
      $script:doneBytes+=$n
      $speed=[long]($downloaded/[Math]::Max(.01,$watch.Elapsed.TotalSeconds))
      Status 'downloading' ('Downloading '+$name+' ('+('{0:N1}' -f ($speed/1MB))+' MB/s).') $speed -Quiet
    }
    if($downloaded -ne $size){throw ('Download ended early: '+$name)}
    $out.Flush()
  }finally{if($out){$out.Dispose()};if($stream){$stream.Dispose()};$res.Dispose()}
  Cancel-Check
  Status 'verifying' ('Verifying '+$name+' against its signed SHA-256.')
  if((File-Sha256 $Path) -cne ([string](Value $Part 'sha256')).ToUpperInvariant()){
    throw ('SHA-256 mismatch for '+$name+'. Nothing was installed.')
  }
}
function Expand-Checked([string]$Zip,[string]$Dest,[long]$Expanded){
  $a=[IO.Compression.ZipFile]::OpenRead($Zip)
  try{
    if($a.Entries.Count -gt 50000){throw 'Release archive contains too many files.'}
    $scheduled=[long]0
    foreach($entry in $a.Entries){
      $scheduled+=$entry.Length
      if($scheduled -gt 8GB -or ($Expanded -gt 0 -and $scheduled -gt $Expanded)){throw 'Release archive uncompressed size exceeds its signed limit.'}
      if((($entry.ExternalAttributes -shr 16) -band 61440) -eq 40960){throw 'Symbolic links are not allowed in release archives.'}
      [void](Within $Dest $entry.FullName.TrimEnd('/','\'))
    }
    Assert-Free ($scheduled+256MB)
    $dirs=New-Object 'Collections.Generic.HashSet[string]' ([StringComparer]::OrdinalIgnoreCase)
    foreach($entry in $a.Entries){
      Cancel-Check
      $path=Within $Dest $entry.FullName.TrimEnd('/','\')
      if($entry.FullName.EndsWith('/') -or $entry.FullName.EndsWith('\')){Ensure-Directory $path;continue}
      if(!$dirs.Add($path)){throw 'Release archive contains duplicate paths.'}
      Ensure-Directory ([IO.Path]::GetDirectoryName($path))
      $inputStream=$entry.Open()
      try{
        $dst=[IO.File]::Open((Native-IOPath $path),[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None)
        try{
          $copied=[long]0;$chunk=New-Object byte[] 131072
          while(($n=$inputStream.Read($chunk,0,$chunk.Length)) -gt 0){
            Cancel-Check;$copied+=$n
            if($copied -gt $entry.Length){throw 'A release archive entry exceeded its declared size.'}
            $dst.Write($chunk,0,$n)
          }
          if($copied -ne $entry.Length){throw 'A release archive entry was truncated.'}
        }finally{$dst.Dispose()}
      }finally{$inputStream.Dispose()}
    }
  }finally{$a.Dispose()}
}
function Artifact-Ready($Part){
  $path=Existing-Component $Part
  $marker=Join-Path $path '.converter-complete'
  return ([IO.File]::Exists($marker) -and [IO.File]::ReadAllText($marker,$utf8) -ceq [string](Value $Part 'sha256'))
}
function Prepare-Release($Verified){
  $m=$Verified.manifest
  $script:targetVersion=[string](Value $m 'version')
  $todo=@((Value $m 'components') | Where-Object {!(Artifact-Ready $_)})
  $script:doneBytes=0;$script:totalBytes=0
  $need=[long](256MB)
  foreach($part in $todo){
    $sz=[long](Value $part 'size')
    $script:totalBytes+=$sz
    $e=[long](Value $part 'expandedSize' 0)
    $need+=$sz+$(if($e){$e}else{$sz*2})
  }
  Assert-Free $need
  $script:pendingDir=Within $Root ('s/'+[guid]::NewGuid().ToString('N').Substring(0,12))
  Ensure-Directory $script:pendingDir
  foreach($part in $todo){
    Cancel-Check

    $id=[string](Value $part 'id')
    $file=Join-Path $script:pendingDir ($id+'.download')
    Status 'downloading' ('Downloading '+$id+'...')
    Download-Part $part $Verified.release $file
    Status 'extracting' ('Preparing '+$id+'...')
    $extract=Join-Path $script:pendingDir $id
    Ensure-Directory $extract
    if((Value $part 'kind') -eq 'zip'){Expand-Checked $file $extract ([long](Value $part 'expandedSize' 0))}
    else{[IO.File]::Move($file,(Within $extract ([string](Value $part 'asset'))))}
    Atomic-Text (Join-Path $extract '.converter-complete') ([string](Value $part 'sha256'))
    $destination=Existing-Component $part
    Ensure-Directory ([IO.Path]::GetDirectoryName($destination))
    if([IO.Directory]::Exists($destination)){
      if(!(Artifact-Ready $part)){throw ('A partial '+$id+' component already exists. No installed version was changed.')}
    }else{[IO.Directory]::Move($extract,$destination)}
    if([IO.File]::Exists($file)){[IO.File]::Delete($file)}
  }
  [void](Check-ComponentSet $m)
}
function Listener-Port{
  $t=New-Object Net.Sockets.TcpListener ([Net.IPAddress]::Loopback),0
  $t.Start()
  try{return [int]$t.LocalEndpoint.Port}finally{$t.Stop()}
}
function Backend-Listening([int]$Port){
  $socket=New-Object Net.Sockets.TcpClient
  try{
    $pending=$socket.ConnectAsync([Net.IPAddress]::Loopback,$Port)
    return ($pending.Wait(125) -and $socket.Connected)
  }catch{return $false}finally{$socket.Dispose()}
}
function Backend-Call($Marker,[string]$Path,[string]$Method='GET'){
  $port=[int](Value $Marker 'port' 0);$token=[string](Value $Marker 'token' '')
  if($port -lt 1024 -or $port -gt 65535 -or $token -notmatch '^[0-9a-f]{64}$'){throw 'Invalid local backend address.'}
  return Invoke-WebRequest -UseBasicParsing -Uri ('http://127.0.0.1:'+$port+$Path) -Headers @{'X-Converter-Launch'=$token} -Method $Method -TimeoutSec 3
}
function Backend-Marked{
  $m=Json-Read $backend
  if(!$m){return $null}
  $child=[int](Value $m 'pid' 0)
  if($child -lt 1){return $null}
  $p=Get-Process -Id $child -ErrorAction SilentlyContinue
  if(!$p){return $null}
  try{
    $started=(Get-Date ([string](Value $m 'startedUtc' ''))).ToUniversalTime()
    if([Math]::Abs(($p.StartTime.ToUniversalTime()-$started).TotalSeconds) -gt 2){return $null}
    if($p.ProcessName -ne 'node'){return $null}
    return $m
  }catch{return $null}
}
function Start-Backend($Manifest,[switch]$Reuse,[switch]$DoNotOpen){
  $v=[string](Value $Manifest 'version')
  if($Reuse){
    # A backend that is closing stops answering before its process ends. Wait for it, then start a new one.
    $until=[datetime]::UtcNow.AddSeconds(12)
    while($old=Backend-Marked){
      if((Value $old 'version') -cne $v){throw 'A previous backend is still running. Wait for it to finish.'}
      try{[void](Backend-Call $old '/api/distribution/idle');$link='http://127.0.0.1:'+([int](Value $old 'port'))+'/';if(!$DoNotOpen){Start-Process -FilePath $link};return $link}
      catch{if([datetime]::UtcNow -ge $until){throw 'An existing Converter O''Matic backend is still responding slowly. Close it or try again shortly.'}}
      Start-Sleep -Milliseconds 250
    }
  }
  $cp=Check-ComponentSet $Manifest
  $vars=@{
   CONVERTER_DATA_DIR=(Join-Path $Root 'data'); CONVERTER_RUNTIME_DIR=[IO.Path]::GetDirectoryName($cp.python)
   CONVERTER_PYTHON=$cp.python; CONVERTER_MODELS_DIR=$cp.models;CONVERTER_AI_MODELS=$cp.models;
   CONVERTER_YTDLP=$cp.ytdlp;CONVERTER_UVR_MODEL=$cp.uvr;CONVERTER_PYAV_DIR=$cp.pyav;
   CONVERTER_WHISPER_MODEL=(Join-Path $cp.models 'whisper');CONVERTER_RELEASE_MODE='1';
   CONVERTER_INSTALL_ROOT=$Root;CONVERTER_APP_VERSION=$v;CONVERTER_DIST_FEED=$FeedUrl;
   CONVERTER_RELEASE_REPOSITORY=$repo;CONVERTER_RELEASE_KEY_N=$keyN;CONVERTER_RELEASE_KEY_E=$keyE;
   PATH=($cp.ffmpeg+';'+[IO.Path]::GetDirectoryName($cp.node)+';'+[IO.Path]::GetDirectoryName($cp.python)+';'+([Environment]::GetEnvironmentVariable('PATH','Process')))
  }
  if($script:testFeed){$vars['CONVERTER_DIST_TEST_FEED']='1'}
  for($i=0;$i -lt 3;$i++){
    $port=Listener-Port

    $token=([guid]::NewGuid().ToString('N')+[guid]::NewGuid().ToString('N'))
    $vars['CONVERTER_PORT']=[string]$port;$vars['CONVERTER_LAUNCH_TOKEN']=$token
    # Separate logs mean the backend cannot keep the installer's stdout pipe open.
    $prior=@{}
    $nullVars=@('NODE_OPTIONS','NODE_PATH','PYTHONHOME','PYTHONPATH','CONVERTER_QA_PORT')
    foreach($var in @($vars.Keys)+$nullVars){$prior[$var]=[Environment]::GetEnvironmentVariable($var,'Process')}
    try{
      foreach($var in $vars.Keys){[Environment]::SetEnvironmentVariable($var,[string]$vars[$var],'Process')}
      foreach($unset in $nullVars){[Environment]::SetEnvironmentVariable($unset,$null,'Process')}
      $p=Start-Process -FilePath $cp.node -ArgumentList ('"'+$cp.app+'"') -WorkingDirectory ([IO.Path]::GetDirectoryName($cp.app)) -WindowStyle Hidden -PassThru -RedirectStandardOutput (Join-Path $state ('backend-'+$port+'.out.log')) -RedirectStandardError (Join-Path $state ('backend-'+$port+'.err.log'))
    }finally{
      foreach($var in $prior.Keys){[Environment]::SetEnvironmentVariable($var,$prior[$var],'Process')}
    }
    try{
      $mark=[ordered]@{pid=$p.Id;port=$port;token=$token;version=$v;startedUtc=$p.StartTime.ToUniversalTime().ToString('o')}
      $started=$false
      for($wait=0;$wait -lt 54;$wait++){
        if($p.HasExited){break}
        if(!(Backend-Listening $port)){Start-Sleep -Milliseconds 125;continue}
        try{
          $health=Backend-Call $mark '/health'
          if([string]$health.Content -ceq 'converter-omatic-ready' -and [string]$health.Headers['X-Converter-Version'] -ceq $v){
            [void](Backend-Call $mark '/api/distribution/idle')
            $started=$true;break
          }
        }catch{}
        Start-Sleep -Milliseconds 250
      }
      if($started){
        Json-Write $backend $mark
        $link='http://127.0.0.1:'+$port+'/'
        if(!$DoNotOpen){Start-Process -FilePath $link}
        return $link
      }
      if(!$p.HasExited){$p.Kill();$p.WaitForExit(5000) | Out-Null} # Only a child created here that never became ready.
    }finally{$p.Dispose()}
  }
  throw ('Converter O''Matic '+$v+' did not pass its startup check.')
}
function Stop-BackendSafely{
  $old=Backend-Marked
  if(!$old){return}
  Status 'waiting' 'Waiting for running media jobs to finish...'
  $until=[datetime]::UtcNow.AddMinutes(15)
  while([datetime]::UtcNow -lt $until){
    Cancel-Check
    if(!(Backend-Marked)){return}
    try{
      $safe=Backend-Call $old '/api/distribution/idle'
      $ready=([string]$safe.Content | ConvertFrom-Json)
      if((Value $ready 'idle' $false)){
        [void](Backend-Call $old '/api/distribution/shutdown' 'POST')
        $script:cancellable=$false
        for($n=0;$n -lt 120;$n++){
          if(!(Backend-Marked)){return}
          Start-Sleep -Milliseconds 250
        }
        throw 'The old backend did not stop safely. The existing installation was kept.'
      }
    }catch{
      if(!$script:cancellable){throw}
      if($_.Exception.Message -notmatch '\b409\b' -and !(Backend-Marked)){return}
    }
    Start-Sleep -Milliseconds 700
  }
  throw 'Media jobs are still active. The update was not installed.'
}
function Path-Quote([string]$Text){return ("'"+$Text.Replace("'","''")+"'")}
function Bootstrap-Invoke([string]$LauncherMode,[string[]]$Hashes,[switch]$Preview){
  $q=Path-Quote $updater
  $hash=$Hashes -join ''','''
  $command='$ErrorActionPreference=''Stop'';$p='+$q+';$s=[Security.Cryptography.SHA256]::Create();try{$h=[BitConverter]::ToString($s.ComputeHash([IO.File]::ReadAllBytes($p))).Replace(''-'','''')}finally{$s.Dispose()};if(@('''+$hash+''') -cnotcontains $h){throw ''Converter O''''Matic installer changed unexpectedly.''};& ([ScriptBlock]::Create([IO.File]::ReadAllText($p))) -Mode '+$LauncherMode+' -InstallRoot '+(Path-Quote $Root)+' -BootstrapPath $p'
  if($Preview){$command+=' -IncludePrerelease'}
  if($script:testFeed -and $NoBrowser){$command+=' -NoBrowser'}
  return [Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($command))
}
function Bytes-Sha256([byte[]]$Bytes){
  $s=[Security.Cryptography.SHA256]::Create()
  try{return [BitConverter]::ToString($s.ComputeHash($Bytes)).Replace('-','')}finally{$s.Dispose()}
}
function Launcher-Trusts([string]$Text,[string]$Hash){
  $m=[regex]::Match($Text,'Case "launch": action = "([A-Za-z0-9+/=]+)"')
  if(!$m.Success){return $false}
  try{return [Text.Encoding]::Unicode.GetString([Convert]::FromBase64String($m.Groups[1].Value)).Contains("'"+$Hash+"'")}catch{return $false}
}
function Launcher-Text([string[]]$Hashes){
  $launch=Bootstrap-Invoke 'Launch' $Hashes
  $update=Bootstrap-Invoke 'Update' $Hashes
  $preview=Bootstrap-Invoke 'Update' $Hashes -Preview
  $cancel=Bootstrap-Invoke 'Cancel' $Hashes
  $remove=Bootstrap-Invoke 'Uninstall' $Hashes
  return (@(
    'Option Explicit',
    'Dim shell, mode, action, powershell, style',
    'Set shell = CreateObject("WScript.Shell")',
    'powershell = shell.ExpandEnvironmentStrings("%SystemRoot%") & "\System32\WindowsPowerShell\v1.0\powershell.exe"',
    'mode = "launch"',
    'If WScript.Arguments.Count > 0 Then mode = LCase(WScript.Arguments(0))',
    'style = 0',
    'Select Case mode',
    ('  Case "launch": action = "'+$launch+'"'),
    ('  Case "update": action = "'+$update+'"'),
    ('  Case "update-prerelease": action = "'+$preview+'"'),
    ('  Case "cancel": action = "'+$cancel+'"'),
    ('  Case "uninstall": action = "'+$remove+'"'),
    '  Case Else: WScript.Quit 2',
    'End Select',
    'shell.Run Chr(34) & powershell & Chr(34) & " -NoProfile -NonInteractive -EncodedCommand " & action, style, False'
  ) -join [Environment]::NewLine)
}
function Set-Launcher($Manifest){
  $vbsFile=Join-Path $Root 'Start.vbs'
  $oldUpdater=$null;$oldVbs=$null
  if([IO.File]::Exists($updater)){$oldUpdater=[IO.File]::ReadAllBytes($updater)}
  if([IO.File]::Exists($vbsFile)){$oldVbs=[IO.File]::ReadAllText($vbsFile,$utf8)}
  $newUpdater=$oldUpdater
  if($Mode -eq 'Install' -or $null -eq $oldUpdater){
    if(!$BootstrapPath -or ![IO.File]::Exists($BootstrapPath)){throw 'The verified bootstrap path was not supplied.'}
    $newUpdater=$utf8.GetBytes([IO.File]::ReadAllText($BootstrapPath,$utf8))
  }
  $newHash=Bytes-Sha256 $newUpdater
  $oldHash=if($null -ne $oldUpdater){Bytes-Sha256 $oldUpdater}else{''}
  $replace=$newHash -cne $oldHash
  # While Update.ps1 is swapped, Start.vbs accepts both versions, so an interruption cannot break the launcher.
  # The old version is accepted only if the existing launcher already trusted it.
  $bridge=if($replace -and $oldHash -and $null -ne $oldVbs -and (Launcher-Trusts $oldVbs $oldHash)){Launcher-Text @($oldHash,$newHash)}else{$null}
  try{
    if($replace){
      if($bridge){Atomic-Text $vbsFile $bridge}
      Atomic-Text $updater ($utf8.GetString($newUpdater))
    }
    Atomic-Text $vbsFile (Launcher-Text @($newHash))
    Set-Shortcut $Manifest
  }catch{
    $failure=$_
    # Restore a working pair in the same safe order. Without a trusted old pair, the new files stay.
    try{
      if($bridge){
        Atomic-Text $vbsFile $bridge
        Atomic-Text $updater ($utf8.GetString($oldUpdater))
      }
      if($null -ne $oldVbs -and ($bridge -or !$replace)){Atomic-Text $vbsFile $oldVbs}
    }catch{}
    throw $failure
  }
}
function Same-File([string]$A,[string]$B){
  if(!$A -or !$B){return $false}
  if($A -eq $B){return $true}
  # A shortcut can report the long form of a path that was given in its short 8.3 form.
  try{$fso=New-Object -ComObject Scripting.FileSystemObject;return $fso.GetFile($A).ShortPath -eq $fso.GetFile($B).ShortPath}catch{return $false}
}
function Own-Shortcut($Link){
  $vbsFile=Join-Path $Root 'Start.vbs'
  if($Link.Arguments -eq ('"'+$vbsFile+'"')){return $true}
  return (!$Link.Arguments -and (Same-File $Link.TargetPath $vbsFile))
}
function Set-Shortcut($Manifest){
  $parts=Check-ComponentSet $Manifest
  $ico=Join-Path ([IO.Path]::GetDirectoryName($parts.app)) 'converter.ico'
  if([IO.File]::Exists($ico)){[IO.File]::Copy($ico,(Join-Path $Root 'converter.ico'),$true)}
  if($NoShortcut){return}
  $desk=Get-Shortcut-Directory
  if(!$desk){throw 'The desktop shortcut folder could not be located.'}
  $shell=New-Object -ComObject WScript.Shell
  $link=Local-ShortcutPath $desk
  $lnk=$shell.CreateShortcut($link)
  if([IO.File]::Exists($link) -and !(Own-Shortcut $lnk)){
      Write-Host 'An existing shortcut was kept. The new shortcut is named Converter O''Matic (installed).'
      $link=Join-Path $desk "Converter O'Matic (installed).lnk"
      $lnk=$shell.CreateShortcut($link)
      if([IO.File]::Exists($link) -and !(Own-Shortcut $lnk)){throw 'An unrelated shortcut already uses both Converter O''Matic names.'}
  }
  $lnk.TargetPath=Join-Path $env:SystemRoot 'System32\wscript.exe'
  $lnk.Arguments='"'+(Join-Path $Root 'Start.vbs')+'"'
  $lnk.WorkingDirectory=$Root
  if([IO.File]::Exists((Join-Path $Root 'converter.ico'))){$lnk.IconLocation=(Join-Path $Root 'converter.ico')+',0'}
  $lnk.Description='Converter O''Matic'
  $lnk.Save()
}
function Get-Shortcut-Directory{
  if($script:testFeed -and $env:CONVERTER_DIST_TEST_DESKTOP){return [IO.Path]::GetFullPath($env:CONVERTER_DIST_TEST_DESKTOP)}
  return [Environment]::GetFolderPath('DesktopDirectory')
}
function Local-ShortcutPath($Desktop){return Join-Path $Desktop "Converter O'Matic.lnk"}
function Restore-Safe($Old,$Failure){
  if($Old){
    Json-Write $current $Old
    try{
      $script:appUrl=Start-Backend $Old -Reuse -DoNotOpen:$NoBrowser
      return ($Failure+' Previous version restored.')
    }catch{return ($Failure+' Previous files were restored. Open the shortcut to retry startup.')}
  }
  if([IO.File]::Exists($current)){[IO.File]::Delete($current)}
  return $Failure
}
function Remove-App{
  if(!$NoShortcut){
    $desk=Get-Shortcut-Directory
    if($desk){$shell=New-Object -ComObject WScript.Shell
      foreach($name in @("Converter O'Matic.lnk","Converter O'Matic (installed).lnk")){
        $path=Join-Path $desk $name
        if([IO.File]::Exists($path) -and (Own-Shortcut $shell.CreateShortcut($path))){[IO.File]::Delete($path)}
      }
    }
  }
  foreach($id in @('app','node','ffmpeg','python','ytdlp','pyav')){
    $loc=Within $Root ('components/'+$id)

    if([IO.Directory]::Exists($loc)){[IO.Directory]::Delete($loc,$true)}
  }
  foreach($name in @('current.json','previous.json','Start.vbs','Update.ps1','converter.ico')){
    $file=Within $Root $name;if([IO.File]::Exists($file)){[IO.File]::Delete($file)}
  }
  Write-Host 'Converter O''Matic was removed. Settings, history and AI model data were kept.'
}
$old=$null
$got=$false
$lock=$null
if($Mode -eq 'Cancel'){
  if([IO.File]::Exists($ownerFile) -and (Value (Json-Read $progressFile) 'cancellable' $false)){Atomic-Text $cancelFile 'cancel'}
  return
}
try{
  if($Mode -eq 'Install'){
    Ensure-Directory $Root
    if(![IO.File]::Exists($ownerFile)){
      if(@(Get-ChildItem -LiteralPath $Root -Force).Count){throw 'Choose an empty installation directory.'}
      Json-Write $ownerFile @{product='ConverterOMatic';schema=1}
    }
  }
  if((Value (Json-Read $ownerFile) 'product') -ne 'ConverterOMatic'){throw 'This folder is not a Converter O''Matic installation.'}
  $h=[Security.Cryptography.SHA256]::Create()
  try{$mutexName='Local\ConverterOMatic_'+([BitConverter]::ToString($h.ComputeHash($utf8.GetBytes($Root.ToLowerInvariant()))) -replace '-','')}finally{$h.Dispose()}
  $lock=New-Object Threading.Mutex($false,$mutexName)
  try{$got=$lock.WaitOne(0)}catch [Threading.AbandonedMutexException]{$got=$true}
  if(!$got){if($Mode -eq 'Launch'){return};throw 'Converter O''Matic is already installing or updating.'}
  Ensure-Directory $state;Ensure-Directory (Join-Path $Root 'data')
  $old=Json-Read $current
  $savedFeed=Join-Path $Root 'fixture-feed.txt'
  if(!$FeedUrl -and [IO.File]::Exists($savedFeed) -and $testAllowed){$FeedUrl=[IO.File]::ReadAllText($savedFeed,$utf8)}
  if($FeedUrl){
    $fixture=[uri]$FeedUrl
    if(!$testAllowed -or $fixture.Scheme -ne 'http' -or $fixture.Host -ne '127.0.0.1'){throw 'Only the test bootstrap can use a loopback release feed.'}
    $script:testFeed=$true
    if($Mode -eq 'Install'){Atomic-Text $savedFeed $FeedUrl}
  }else{$FeedUrl=$defaultFeed}
  if($Mode -eq 'Launch' -and !$old){throw 'No installed version was found. Run the official installer.'}
  if($Mode -eq 'Launch'){
    try{$script:appUrl=Start-Backend $old -Reuse -DoNotOpen:$NoBrowser}
    catch{
      $earlier=Json-Read (Join-Path $Root 'previous.json')
      if(!$earlier){throw}
      $script:cancellable=$false;$script:targetVersion=[string](Value $old 'version')
      $msg=Restore-Safe $earlier 'The new version could not start.'
      Status 'error' $msg
      if(!$script:appUrl){throw $msg}
    }
    return $script:appUrl
  }
  if([IO.File]::Exists($cancelFile)){[IO.File]::Delete($cancelFile)}
  if($Mode -eq 'Uninstall'){Stop-BackendSafely;Remove-App;return}
  Status 'checking' 'Checking for an approved release...'
  $releaseUrl=$FeedUrl
  if($Mode -eq 'Update' -and [bool](Value (Json-Read (Join-Path $Root 'data/update-preferences.json')) 'prerelease' $false)){$IncludePrerelease=$true}
  if($IncludePrerelease -and !$script:testFeed){$releaseUrl='https://api.github.com/repos/'+$repo+'/releases?per_page=30'}
  $new=Read-VerifiedManifest $releaseUrl ([bool]$IncludePrerelease)
  $script:manifest=$new.manifest
  $script:targetVersion=[string](Value $new.manifest 'version')
  if($old){
    $cmp=Compare-Version $script:targetVersion ([string](Value $old 'version'))
    if($cmp -lt 0 -or ($cmp -eq 0 -and $Mode -eq 'Update')){
      $script:appUrl=Start-Backend $old -Reuse -DoNotOpen:$NoBrowser
      $script:cancellable=$false;Status 'complete' 'Your installed version is up to date.'
      return $script:appUrl
    }
  }
  Prepare-Release $new
  Cancel-Check
  Stop-BackendSafely
  Cancel-Check
  $script:cancellable=$false

  Status 'installing' 'Switching to the verified version...'
  if($old){Json-Write (Join-Path $Root 'previous.json') $old}
  $script:attemptedSwap=$true
  Json-Write $current $new.manifest
  Status 'restarting' 'Starting and checking the new version...'
  $script:appUrl=Start-Backend $new.manifest -DoNotOpen
  if($Mode -eq 'Install' -or ![IO.File]::Exists($updater)){Set-Launcher $new.manifest}
  $msg=if($Mode -eq 'Install'){('Converter O''Matic '+$script:targetVersion+' installed successfully.')}else{('Updated successfully to '+$script:targetVersion+'.')}
  Status 'complete' $msg
  if(!$NoBrowser){Start-Process -FilePath $script:appUrl}
  return $script:appUrl
}catch{
  $msg=$_.Exception.Message
  if($got -and $Mode -notin @('Launch','Cancel','Uninstall')){
    if($script:attemptedSwap){
      try{Stop-BackendSafely}catch{}
      $msg=Restore-Safe $old $msg
    }
    if($_.Exception -is [OperationCanceledException]){Status 'cancelled' $msg;return}
    Status 'error' $msg
  }
  throw $msg
}finally{
  if($script:pendingDir -and $script:pendingDir.StartsWith((Join-Path $Root 'staging')+'\',[StringComparison]::OrdinalIgnoreCase) -and [IO.Directory]::Exists($script:pendingDir)){
    try{[IO.Directory]::Delete($script:pendingDir,$true)}catch{}
  }
  if($got -and $Mode -ne 'Launch' -and [IO.File]::Exists($cancelFile)){[IO.File]::Delete($cancelFile)}
  if($got -and $lock){$lock.ReleaseMutex()}
  if($lock){$lock.Dispose()}
}

