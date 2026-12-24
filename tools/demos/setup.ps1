# Prepares everything the demos need, under .demo/ (git-ignored):
#   .demo/wt            a clean worktree of -Ref (other sessions may be editing the checkout), installed and built
#   .demo/home-<name>   one hub home per demo: fake media and system, the Edges it shows, a dock, edgeScreen off
#   .demo/edgestart     EdgeStart's made-up game art
#   .demo/tree.txt      where the demo hub runs from (the worktree, or this checkout with -Here)
# -Here: no worktree, this checkout as it is (only when it is clean and nobody else is editing it).
# Usage: .\tools\demos\setup.ps1 [-Ref HEAD] [-Here] [-Homes main,edges,flare,start,swap,diver,capture,fin,window]
param([string]$Ref = 'HEAD', [string[]]$Homes = @('main', 'edges', 'flare', 'start', 'swap', 'diver', 'capture', 'fin', 'window'), [switch]$Here)
$ErrorActionPreference = 'Stop'
$D = $PSScriptRoot
$repo = (Resolve-Path "$D\..\..").Path
$work = Join-Path $repo '.demo'
$wt = $Here ? $repo : (Join-Path $work 'wt')
function Invoke-Step([scriptblock]$b) { & $b; if ($LASTEXITCODE) { throw "failed: $b" } }

New-Item -ItemType Directory -Force $work | Out-Null
if (-not $Here) {
  if (Test-Path $wt) { Invoke-Step { git -C $repo worktree remove --force $wt } }
  Invoke-Step { git -C $repo worktree add --detach $wt $Ref }
}
Set-Content (Join-Path $work 'tree.txt') $wt
Push-Location $wt
try {
  if (-not $Here) { Invoke-Step { pnpm install --frozen-lockfile } }
  Invoke-Step { pnpm build }                              # the hub serves apps/widget/dist/ui
  foreach ($id in 'discord', 'arc-raiders', 'flaresync', 'edgeplay', 'cockpitswap', 'helldivers', 'captuwured', 'jellyfin', 'jellyfin-mpv', 'appswap') { Invoke-Step { node modules/build.mjs $id } }
} finally { Pop-Location }

function New-DemoHome([string]$Name, [string[]]$Dock, [string[]]$Edges) {
  $h = Join-Path $work "home-$Name"
  if (Test-Path $h) { Remove-Item $h -Recurse -Force }
  New-Item -ItemType Directory -Force "$h\modules\media", "$h\modules\system", "$h\modules-data\launcher" | Out-Null
  Set-Content "$h\modules\package.json" '{ "type": "commonjs" }'
  # Fake media and system in every home: otherwise the PC's real music and name show up.
  Copy-Item "$D\fakes\media.js" "$h\modules\media\index.js"
  Copy-Item "$D\fakes\system.js" "$h\modules\system\index.js"
  Copy-Item "$D\launcher.json" "$h\modules-data\launcher\launcher.json"
  # edgeScreen off: the demo hub must never open its window on the real Xeneon.
  [ordered]@{ edgeScreen = $false; language = 'en'; dock = [ordered]@{ order = $Dock; hidden = @(); slots = $Dock } } |
    ConvertTo-Json -Depth 5 | Set-Content "$h\settings.json"
  foreach ($id in $Edges) { Copy-Item "$wt\modules\dist\$id" "$h\modules\$id" -Recurse }
  return $h
}

if ($Homes -contains 'main') { New-DemoHome main @('media', 'system', 'store') @() | Out-Null }
if ($Homes -contains 'edges') {
  $h = New-DemoHome edges @('discord', 'arc-raiders', 'store') @('discord', 'arc-raiders')
  Copy-Item "$D\fakes\discord-hub.js" "$h\modules\discord\hub.js" -Force   # scripted call, chat, DMs
}
if ($Homes -contains 'flare') {
  $h = New-DemoHome flare @('arc-raiders', 'store') @('arc-raiders', 'flaresync')
  Move-Item "$h\modules\flaresync\hub.js" "$h\modules\flaresync\hub-real.js"
  Copy-Item "$D\fakes\flaresync-hub.js" "$h\modules\flaresync\hub.js"      # the made-up account "Voyager"
  New-Item -ItemType Directory -Force "$h\modules-data\flaresync" | Out-Null
  Set-Content "$h\modules-data\flaresync\keys.json" '{ "appKey": "arc_k1_dev", "userKey": "arc_u1_dev" }'
}
# EdgeStart's made-up art, also the pictures of Captuwured's made-up captures.
if ((($Homes -contains 'start') -or ($Homes -contains 'capture')) -and -not (Test-Path "$work\edgestart\art\tiny-logo.png")) { Invoke-Step { node "$D\edgestart\gen-art.mjs" } }
if ($Homes -contains 'start') {
  $h = New-DemoHome start @('edgeplay', 'store') @('edgeplay')
  Invoke-Step { node "$D\edgestart\build-demo.mjs" "$h\modules\edgeplay\hub.js" }  # real hub code, made-up library
}
if ($Homes -contains 'swap') {
  $h = New-DemoHome swap @('cockpitswap', 'store') @('cockpitswap')
  Copy-Item "$D\fakes\cockpitswap-hub.js" "$h\modules\cockpitswap\hub.js" -Force   # made-up states, no window moved
}
if ($Homes -contains 'diver') {
  $h = New-DemoHome diver @('helldivers', 'store') @('helldivers')
  Copy-Item "$D\fakes\helldivers-hub.js" "$h\modules\helldivers\hub.js" -Force     # a made-up war
}
if ($Homes -contains 'window') {
  $h = New-DemoHome window @('appswap', 'store') @('appswap')
  Copy-Item "$D\fakes\appswap-hub.js" "$h\modules\appswap\hub.js" -Force   # made-up apps, no window listed or moved
}
if ($Homes -contains 'capture') {
  $h = New-DemoHome capture @('captuwured', 'store') @('captuwured')
  Copy-Item "$D\fakes\captuwured-hub.js" "$h\modules\captuwured\hub.js" -Force     # made-up captures, no pipe
  New-Item -ItemType Directory -Force "$h\modules\captuwured\art" | Out-Null
  Get-ChildItem "$work\edgestart\art\*-hero.png" | ForEach-Object { Copy-Item $_ "$h\modules\captuwured\art\$($_.Name -replace '-hero', '')" }
}
if ($Homes -contains 'fin') { New-DemoHome fin @('jellyfin', 'store') @('jellyfin', 'jellyfin-mpv') | Out-Null }   # the real hub parts, in front of a fake server (hub.ps1)
"Ready. Start a hub with .\tools\demos\hub.ps1 <main|edges|flare|start|swap|diver|capture|fin|window>"
