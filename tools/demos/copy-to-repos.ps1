# Copies what is in .demo/out into the repositories (this one and the Edge pages cloned next to it, X:\Dev\<repo>).
# Only the files that exist are copied: redo one demo, copy just that one. Then reread the README captions and commit.
$repo = (Resolve-Path "$PSScriptRoot\..\..").Path
$out = Join-Path $repo '.demo\out'
$dev = Split-Path $repo
$map = [ordered]@{
  'all.mp4'                 = "$repo\docs\images\raidtech-edge-demo.mp4"
  'all.gif'                 = "$repo\docs\images\raidtech-edge-demo.gif"
  'edgecord.mp4'            = "$dev\edgecord\assets\edgecord-demo.mp4"
  'edgecord.gif'            = "$dev\edgecord\assets\edgecord-demo.gif"
  'raiderflare.mp4'         = "$dev\raiderflare\assets\raiderflare-demo.mp4"
  'raiderflare.gif'         = "$dev\raiderflare\assets\raiderflare-demo.gif"
  'flaresync.mp4'           = "$dev\raiderflare\assets\flaresync-demo.mp4"
  'flaresync.gif'           = "$dev\raiderflare\assets\flaresync-demo.gif"
  'edgestart.mp4'           = "$dev\edgeplay\assets\edgestart-demo.mp4"
  'edgestart.gif'           = "$dev\edgeplay\assets\edgestart-demo.gif"
  'cockpitswap.mp4'         = "$dev\cockpitswap\assets\cockpitswap-demo.mp4"
  'cockpitswap.gif'         = "$dev\cockpitswap\assets\cockpitswap-demo.gif"
  'cockpitswap\*.png'       = "$dev\cockpitswap\assets"
  'diverlink.mp4'           = "$dev\diverlink\assets\diverlink-demo.mp4"
  'diverlink.gif'           = "$dev\diverlink\assets\diverlink-demo.gif"
  'diverlink\*.png'         = "$dev\diverlink\assets"
  'edgefin.mp4'             = "$dev\edgefin\assets\edgefin-demo.mp4"
  'edgefin.gif'             = "$dev\edgefin\assets\edgefin-demo.gif"
  'edgefin\*.png'           = "$dev\edgefin\assets"
  'captuwured.mp4'          = "$dev\captuwured-edge\assets\captuwured-demo.mp4"
  'captuwured.gif'          = "$dev\captuwured-edge\assets\captuwured-demo.gif"
  'captuwured\*.png'        = "$dev\captuwured-edge\assets"
  'appswap.mp4'             = "$dev\appswap\assets\appswap-demo.mp4"
  'appswap.gif'             = "$dev\appswap\assets\appswap-demo.gif"
  'appswap\*.png'           = "$dev\appswap\assets"
  'raiderflare\*.png'       = "$dev\raiderflare\assets"
  'flaresync\*.png'         = "$dev\raiderflare\assets"
}
foreach ($n in 'featured', 'grid', 'shelf', 'carousel', 'list', 'sheet', 'settings', 'console-keys', 'standing') {
  $map["edgestart-shots\$n.png"] = "$dev\edgeplay\assets\$n.png"
}
$map['edgestart-shots\cartridges-inserted.png'] = "$dev\edgeplay\assets\cartridges.png"   # the README shows one inserted
foreach ($k in $map.Keys) {
  $src = Join-Path $out $k
  if (Test-Path $src) { Copy-Item $src $map[$k] -Force; "$k -> $($map[$k])" }
}
