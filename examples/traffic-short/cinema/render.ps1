param([ValidateSet('Pilot','Traffic')] [string] $Mode='Traffic',
      [string] $Chrome='C:/Program Files/Google/Chrome/Application/chrome.exe')
$ErrorActionPreference='Stop'
Push-Location $PSScriptRoot
$oldTemp=$env:TEMP
$oldTmp=$env:TMP
try {
  $env:TEMP=$env:TMP=(New-Item -ItemType Directory -Force -Path .render-tmp).FullName
  $probe=if ($env:VIDEO_BIN) { Join-Path $env:VIDEO_BIN 'ffprobe.exe' } else { 'ffprobe' }
  $name=if($Mode -eq 'Pilot'){'pilot'}else{'film'}
  $duration=if($Mode -eq 'Pilot'){4}else{12}
  $out=Join-Path $PSScriptRoot "$name-vertical.mp4"
  function Read-ClipInfo($path) {
    $json=& $probe -v error -select_streams v:0 -show_entries stream=width,height,duration,nb_frames,codec_name -of json $path
    if ($LASTEXITCODE) {throw 'Could not read video.'}
    ($json | ConvertFrom-Json).streams[0]
  }
  $clips=if($Mode -eq 'Pilot'){@('pilot')}else{@('pilot','speed')}
  foreach ($clip in $clips) {
    $inputInfo=Read-ClipInfo "public/$clip.mp4"
    if ([double]$inputInfo.duration -lt 3.98 -or [math]::Abs($inputInfo.width/$inputInfo.height-9/16) -gt 0.025) {throw 'Check length and 9:16 framing.'}
  }
  & .\node_modules\.bin\remotion.cmd render src/index.jsx $Mode $out --concurrency=4 --codec=h264 "--browser-executable=$Chrome" --log=info
  if ($LASTEXITCODE) { throw 'Render failed.' }
  $info=Read-ClipInfo $out
  if ($info.nb_frames -ne $duration*30 -or $info.width -ne 1080 -or $info.height -ne 1920 -or $info.codec_name -ne 'h264') { throw 'Unexpected output format.' }
  $info
} finally {
  $env:TEMP=$oldTemp
  $env:TMP=$oldTmp
  Pop-Location
}
