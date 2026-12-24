# Prepares everything the demos need, under .demo/ (git-ignored):
#   .demo/wt            a clean worktree of -Ref (other sessions may be editing the checkout), installed and built
#   .demo/home-<name>   one hub home per demo: fake media and system, the Edges it shows, a dock, edgeScreen off
#   .demo/edgestart     EdgeStart's made-up game art
# Usage: .\tools\demos\setup.ps1 [-Ref HEAD] [-Homes main,edges,flare,start]
param([string]$Ref = 'HEAD', [string[]]$Homes = @('main', 'edges', 'flare', 'start', 'swap'))
$ErrorActionPreference = 'Stop'
$D = $PSScriptRoot
$repo = (Resolve-Path "$D\..\..").Path
$work = Join-Path $repo '.demo'
$wt = Join-Path $work 'wt'
function Invoke-Step([scriptblock]$b) { & $b; if ($LASTEXITCODE) { throw "failed: $b" } }

New-Item -ItemType Directory -Force $work | Out-Null
if (Test-Path $wt) { Invoke-Step { git -C $repo worktree remove --force $wt } }
Invoke-Step { git -C $repo worktree add --detach $wt $Ref }
Push-Location $wt
try {
  Invoke-Step { pnpm install --frozen-lockfile }
  Invoke-Step { pnpm build }                              # the hub serves apps/widget/dist/ui
  foreach ($id in 'discord', 'arc-raiders', 'flaresync', 'edgeplay', 'cockpitswap') { Invoke-Step { node modules/build.mjs $id } }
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
if ($Homes -contains 'start') {
  $h = New-DemoHome start @('edgeplay', 'store') @('edgeplay')
  if (-not (Test-Path "$work\edgestart\art\tiny-logo.png")) { Invoke-Step { node "$D\edgestart\gen-art.mjs" } }
  Invoke-Step { node "$D\edgestart\build-demo.mjs" "$h\modules\edgeplay\hub.js" }  # real hub code, made-up library
}
if ($Homes -contains 'swap') {
  $h = New-DemoHome swap @('cockpitswap', 'store') @('cockpitswap')
  Copy-Item "$D\fakes\cockpitswap-hub.js" "$h\modules\cockpitswap\hub.js" -Force   # made-up states, no window moved
}
"Ready. Start a hub with .\tools\demos\hub.ps1 <main|edges|flare|start|swap>"
