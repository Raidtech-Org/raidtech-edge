# Starts the demo hub on port 47830 from the tree setup.ps1 chose (.demo/tree.txt) with the home .demo/home-<name> (stops the previous one first).
#   -Game also (re)starts the fake ARC Raiders pipe (fakegame.mjs), fresh: it keeps its state between takes.
#   -Stop stops the hub and the fake game.
# Usage: .\tools\demos\hub.ps1 main|edges|flare|start|swap|diver|window [-Game]    |    .\tools\demos\hub.ps1 -Stop
param([ValidateSet('main', 'edges', 'flare', 'start', 'swap', 'diver', 'window')][string]$Name, [switch]$Game, [switch]$Stop)
$work = Join-Path (Resolve-Path "$PSScriptRoot\..\..").Path '.demo'
foreach ($f in 'hub.pid', 'game.pid') {
  $pf = Join-Path $work $f
  if ((Test-Path $pf) -and ($Stop -or $f -ne 'game.pid' -or $Game)) {
    Stop-Process -Id (Get-Content $pf) -Force -ErrorAction SilentlyContinue; Remove-Item $pf
  }
}
if ($Stop) { return }
if (-not $Name) { throw 'Give a home: main, edges, flare, start, swap, diver or window' }
$h = Join-Path $work "home-$Name"
if (-not (Test-Path $h)) { throw "No ${h}: run setup.ps1 first" }

$env:RAIDTECH_HUB_PORT = $env:DEMO_PORT ? $env:DEMO_PORT : '47830'
$env:RAIDTECH_EDGE_HOME = $h
$env:RAIDTECH_ARC_PIPE = '\\.\pipe\arc-raiders-demo'
# Never open the window on the real Xeneon (the hub may have saved settings since setup).
$sf = Join-Path $h 'settings.json'
$j = Get-Content $sf -Raw | ConvertFrom-Json
$j | Add-Member -NotePropertyName edgeScreen -NotePropertyValue $false -Force
$j | ConvertTo-Json -Depth 10 | Set-Content $sf

if ($Game) {
  $g = Start-Process node -ArgumentList "`"$PSScriptRoot\fakegame.mjs`"" -WindowStyle Hidden -PassThru
  $g.Id | Set-Content (Join-Path $work 'game.pid')
}
$tree = Get-Content (Join-Path $work 'tree.txt') -ErrorAction SilentlyContinue
$p = Start-Process node -ArgumentList 'apps/hub/src/main.ts', '--no-tray' -WorkingDirectory ($tree ? $tree : (Join-Path $work 'wt')) `
  -WindowStyle Hidden -PassThru -RedirectStandardError (Join-Path $work 'hub.err')
$p.Id | Set-Content (Join-Path $work 'hub.pid')
Start-Sleep 5
"Demo hub on http://localhost:$env:RAIDTECH_HUB_PORT with home-$Name" + $(if ($Game) { ', fake game on' } else { '' })
