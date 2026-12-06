# Pictures from the game for RaiderFlare and FlareSync, taken from the community archive
# https://github.com/Teralix42/ArcRaidersAssets and made small enough for the Xeneon:
#   arc-raiders/art/arc/<arc id>.jpg     the ARC's codex photo (480×240)
#   arc-raiders/art/ping/<arc id>.png    the silhouette the game shows when you ping that ARC (64 px, white)
#   arc-raiders/art/map/<map id>.jpg     the map's illustration (960 wide)
#   arc-raiders/art/cond/<name>.jpg      a map condition's illustration (960 wide); <name> as in art.ts
#   arc-raiders/art/full/<map id>.jpg    the in-game map, whole (2560 wide)
#   flaresync/art/trader/<name>.png      a trader's round portrait (128 px)
# The emote icons (arc-raiders/emotes.png, emotes.ts) are made apart.
#
#   pwsh modules/tools/game-art.ps1 [-Cache <folder>]   (Windows: uses System.Drawing)
param([string]$Cache = (Join-Path ([IO.Path]::GetTempPath()) "arc-raiders-assets"))
$ErrorActionPreference = "Stop"
Add-Type -AssemblyName System.Drawing
$repo = "https://raw.githubusercontent.com/Teralix42/ArcRaidersAssets/main/Images"
$mods = Split-Path $PSScriptRoot

# Our ids → the archive's files (under Images/).
$arcPhoto = @{
  "arc-turbine" = "Codex/ARC/T_UI_ARC_Monolith.png"; vaporizer = "Codex/ARC/T_UI_ARC_LaserRocketeer.png"
  rocketeer = "Codex/ARC/T_UI_ARC_Rocketeer.png"; firefly = "Codex/ARC/T_UI_ARC_Firefly.png"; hornet = "Codex/ARC/T_UI_ARC_Hornet.png"
  snitch = "Codex/ARC/T_UI_ARC_Snitch.png"; wasp = "Codex/ARC/T_UI_ARC_Wasp.png"; spotter = "Codex/ARC/T_UI_ARC_Spotter.png"
  bully = "Codex/ARC/T_UI_ARC_Tarragon.png"; bombardier = "Codex/ARC/T_UI_Bombardier.png"; bastion = "Codex/ARC/T_UI_ARC_Chonk.png"
  leaper = "Codex/ARC/T_UI_ARC_Bison.png"; shredder = "Codex/ARC/T_UI_ARC_Shredder.png"; "arc-surveyor" = "Codex/ARC/T_UI_ARC_Rollbot.png"
  skulker = "Codex/ARC/T_UI_ARC_Meerkat.png"; comet = "Codex/ARC/T_UI_ARC_Comet.png"; fireball = "Codex/ARC/T_UI_ARC_Fireball.png"
  pop = "Codex/ARC/T_UI_ARC_Pop.png"; tick = "Codex/ARC/T_UI_ARC_Tick.png"; hydra = "Codex/ARC/T_UI_ARC_Kebab.png"
  sentinel = "Codex/ARC/T_UI_ARC_Sniper.png"; turret = "Codex/ARC/T_UI_ARC_Turret.png"
  matriarch = "World/MapConditions/T_UI_MapCondition_Spearmint.png"; queen = "Codex/EntryTile/T_UI_Codex_ARC_Queen_EntryTile.png"
}
$core = "Icons/Core/UI/UI_Elements/Icons/Enemies"
$arcPing = @{
  "arc-turbine" = "Icons/Enemies/T_UI_Ping_Enemy_Monolith.png"; vaporizer = "Icons/Enemies/T_UI_Ping_Enemy_Rocketeer_Laser.png"
  rocketeer = "$core/T_UI_Ping_Enemy_Drone_Heavy.png"; firefly = "Icons/Enemies/T_UI_Ping_Enemy_Hornet_Flame.png"
  hornet = "Icons/Enemies/T_UI_Enemy_Drone_Hornet.png"; snitch = "$core/T_UI_Ping_Enemy_Drone_Scout.png"; wasp = "$core/T_UI_Ping_Enemy_Drone_Light.png"
  spotter = "$core/T_UI_Ping_Enemy_Pinger.png"; bully = "Icons/Enemies/T_UI_Ping_Enemy_Tarragon.png"; bombardier = "Icons/Enemies/T_UI_Ping_Enemy_Bombardier.png"
  bastion = "Icons/Enemies/T_UI_Ping_Enemy_Chonk.png"; leaper = "$core/T_UI_Ping_Enemy_Bison.png"; shredder = "Icons/T_UI_Ping_Enemy_Shredder.png"
  "arc-surveyor" = "$core/T_UI_Ping_Enemy_Rollbot.png"; skulker = "Icons/Enemies/T_UI_Ping_Enemy_Meerkat.png"; comet = "Icons/Enemies/T_UI_Ping_Enemy_Boom.png"
  fireball = "$core/T_UI_Ping_Enemy_Fireball.png"; pop = "$core/T_UI_Ping_Enemy_Pop.png"; tick = "$core/T_UI_Ping_Enemy_Tick.png"
  hydra = "Icons/Enemies/T_UI_Ping_Enemy_Kebab.png"; sentinel = "Icons/Enemies/T_UI_Ping_Enemy_Sniper.png"; turret = "$core/T_UI_Ping_Enemy_Turret.png"
  matriarch = "$core/T_UI_Ping_Enemy_Spearmint.png"; queen = "$core/T_UI_Ping_Enemy_Peppermint.png"
}
$maps = @{
  "dam-battleground" = "Dam"; "the-spaceport" = "Spaceport"; "buried-city" = "BuriedCity"; "blue-gate" = "TheBlueGate_02"
  "stella-montis" = "StellaMontis"; "riven-tides" = "RivenTides"; "pendola-pass" = "FrozenTrail"
}
# The in-game map (the HUD's, without the underground layers).
$fullMaps = @{
  "dam-battleground" = "Dam_01"; "the-spaceport" = "Spaceport_01"; "buried-city" = "BuriedCity_01"; "blue-gate" = "TheBlueGate_01"
  "stella-montis" = "MountainCompound_01"; "riven-tides" = "RivenTides_01"; "pendola-pass" = "FrozenTrail_01"
}
$conds = "BirdCity", "BuriedTreasure", "ColdSnap", "ElectromagneticStorm", "Extractor", "Frigate", "Harvester", "HiddenBunker", "HuskGraveyard",
  "LaunchTowerLoot", "LockedGate", "LushBlooms", "NightRaid", "ProspectingProbes", "Redirection", "Spearmint", "Turbulence", "UncoveredCaches"
$traders = "Apollo", "Bilguun", "Celeste", "Ermal", "Lance", "Shani", "TianWen"

function Get-Source([string]$rel) {
  $file = Join-Path $Cache ($rel -replace '/', '__')
  if (-not (Test-Path $file)) {
    New-Item -ItemType Directory -Force $Cache | Out-Null
    curl.exe -sSfL -o $file "$repo/$rel"
    if ($LASTEXITCODE) { throw "download failed: $rel" }
  }
  $file
}

$jpeg = [System.Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object MimeType -eq "image/jpeg"
# Draws $src into a $w×$h picture, covering it (centred crop, $fy = where the crop sits vertically, 0 top .. 1 bottom).
function Save-Picture([string]$src, [string]$out, [int]$w, [int]$h, [string]$kind, [double]$fy = 0.5) {
  $img = [System.Drawing.Image]::FromFile($src)
  try {
    if ($h -eq 0) { $h = [int][math]::Round($w * $img.Height / $img.Width) } # whole picture, $w wide
    $scale = [math]::Max($w / $img.Width, $h / $img.Height)
    $sw = $w / $scale; $sh = $h / $scale
    $sx = ($img.Width - $sw) / 2; $sy = ($img.Height - $sh) * $fy
    $fmt = if ($kind -eq "png") { [System.Drawing.Imaging.PixelFormat]::Format32bppArgb } else { [System.Drawing.Imaging.PixelFormat]::Format24bppRgb }
    $bmp = New-Object System.Drawing.Bitmap $w, $h, $fmt
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.InterpolationMode = "HighQualityBicubic"; $g.PixelOffsetMode = "HighQuality"; $g.SmoothingMode = "HighQuality"
    if ($kind -ne "png") { $g.Clear([System.Drawing.Color]::Black) }
    $g.DrawImage($img, (New-Object System.Drawing.RectangleF 0, 0, $w, $h), (New-Object System.Drawing.RectangleF $sx, $sy, $sw, $sh), [System.Drawing.GraphicsUnit]::Pixel)
    $g.Dispose()
    New-Item -ItemType Directory -Force (Split-Path $out) | Out-Null
    if ($kind -eq "png") { $bmp.Save($out, [System.Drawing.Imaging.ImageFormat]::Png) }
    else {
      $p = New-Object System.Drawing.Imaging.EncoderParameters 1
      $p.Param[0] = New-Object System.Drawing.Imaging.EncoderParameter ([System.Drawing.Imaging.Encoder]::Quality), 78L
      $bmp.Save($out, $jpeg, $p)
    }
    $bmp.Dispose()
  } finally { $img.Dispose() }
}

$art = Join-Path $mods "arc-raiders/art"
Remove-Item -Recurse -Force $art -ErrorAction SilentlyContinue
foreach ($k in $arcPhoto.Keys) { Save-Picture (Get-Source $arcPhoto[$k]) "$art/arc/$k.jpg" 480 240 "jpg" $(if ($arcPhoto[$k] -match 'EntryTile') { 0.3 } else { 0.5 }) }
foreach ($k in $arcPing.Keys) { Save-Picture (Get-Source $arcPing[$k]) "$art/ping/$k.png" 64 64 "png" }
foreach ($k in $maps.Keys) { Save-Picture (Get-Source "World/Locations/T_UI_Location_$($maps[$k]).png") "$art/map/$k.jpg" 960 480 "jpg" }
foreach ($k in $fullMaps.Keys) { Save-Picture (Get-Source "World/UI/Ingame/HUD/Map/Assets/T_InGameMap_$($fullMaps[$k]).png") "$art/full/$k.jpg" 2560 0 "jpg" }
foreach ($c in $conds) { Save-Picture (Get-Source "World/MapConditions/T_UI_MapCondition_$c.png") "$art/cond/$($c.ToLowerInvariant()).jpg" 960 480 "jpg" }
$fs = Join-Path $mods "flaresync/art/trader"
Remove-Item -Recurse -Force $fs -ErrorAction SilentlyContinue
foreach ($t in $traders) { Save-Picture (Get-Source "Characters/NPC/miniature_portraits/T_UI_TRADER_$t.png") "$fs/$($t.ToLowerInvariant()).png" 128 128 "png" }

$all = Get-ChildItem -Recurse -File $art, $fs
"$($all.Count) pictures, $([math]::Round(($all | Measure-Object Length -Sum).Sum / 1KB)) KB"
