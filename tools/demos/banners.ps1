# Renders the banners (hand-drawn SVGs) to .demo/out/banner-*.png at 2x, to check them after an edit.
$repo = (Resolve-Path "$PSScriptRoot\..\..").Path
$dev = Split-Path $repo
$out = Join-Path $repo '.demo\out'
New-Item -ItemType Directory -Force $out | Out-Null
$edge = 'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe'
$banners = [ordered]@{ main = "$repo\docs\images\banner.svg"; raiderflare = "$dev\raiderflare\assets\banner.svg"; edgestart = "$dev\edgeplay\assets\banner.svg"; edgecord = "$dev\edgecord\assets\banner.svg"; diverlink = "$dev\diverlink\assets\banner.svg"; edgefin = "$dev\edgefin\assets\banner.svg"; captuwured = "$dev\captuwured-edge\assets\banner.svg"; appswap = "$dev\appswap\assets\banner.svg" }
foreach ($k in $banners.Keys) {
  if (-not (Test-Path $banners[$k])) { continue }
  $url = 'file:///' + ($banners[$k] -replace '\\', '/')
  $html = Join-Path $out "banner-$k.html"
  Set-Content $html "<html><body style='margin:0;background:#000'><img src='$url' width=2400></body></html>"
  & $edge --headless --disable-gpu --hide-scrollbars --window-size=2400,640 --screenshot="$out\banner-$k.png" "file:///$html" 2>$null | Out-Null
}
Start-Sleep 3
Get-ChildItem "$out\banner-*.png" | ForEach-Object { $_.FullName }
