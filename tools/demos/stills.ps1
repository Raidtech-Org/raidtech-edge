# Takes the RaiderFlare and FlareSync screenshots into .demo/out/raiderflare and .demo/out/flaresync.
# Needs the demo hub on the flare home with the fake game: .\tools\demos\hub.ps1 flare -Game
# (EdgeStart's stills come from: node tools\demos\edgestart\record.mjs shots, on the start home.)
$out = Join-Path (Resolve-Path "$PSScriptRoot\..\..").Path '.demo\out'
New-Item -ItemType Directory -Force "$out\raiderflare", "$out\flaresync" | Out-Null
# FlareSync's made-up account waits for the live public data: on a fresh home, let the hub fetch it first.
$pub = Join-Path (Resolve-Path "$PSScriptRoot\..\..").Path '.demo\home-flare\modules-data\flaresync\public.json'
for ($i = 0; $i -lt 60 -and -not (Test-Path $pub); $i++) { Start-Sleep 1 }
Invoke-WebRequest http://localhost:47841/hit -UseBasicParsing | Out-Null   # some damage, so the bars aren't all full
$maps = 'button::Map conditions|button.ar-dest::Dam Battlegrounds'
$shots = @(
  @{ OUT = 'raiderflare\raid.png'; SIZE = '2560x720'; PROBE = '' },
  @{ OUT = 'raiderflare\maps.png'; SIZE = '2560x720'; PROBE = $maps },
  @{ OUT = 'raiderflare\raid-portrait.png'; SIZE = '720x2560'; PROBE = '' },
  @{ OUT = 'raiderflare\maps-portrait.png'; SIZE = '720x2560'; PROBE = $maps }
)
$pages = [ordered]@{ home = 'Home'; projects = 'Projects'; quests = 'Quests'; raids = 'Raids'; research = 'Research'; stash = 'Stash'; upgrades = 'Upgrades' }
foreach ($k in $pages.Keys) { $shots += @{ OUT = "flaresync\flaresync-$k.png"; SIZE = '2560x720'; PROBE = "button::FlareSync|.fs-nav .ar-dest::$($pages[$k])" } }
$shots += @{ OUT = 'flaresync\flaresync-where.png'; SIZE = '2560x720'; PROBE = 'button::FlareSync|.fs-nav .ar-dest::Needed items|button::Where to find' }
$env:PAGE = 'RaiderFlare'
foreach ($s in $shots) {
  $env:OUT = $s.OUT; $env:SIZE = $s.SIZE; $env:PROBE = $s.PROBE
  node "$PSScriptRoot\record.mjs" page shot 2>&1 | Select-Object -Last 1
}
$env:OUT = $null; $env:SIZE = $null; $env:PAGE = $null; $env:PROBE = $null
