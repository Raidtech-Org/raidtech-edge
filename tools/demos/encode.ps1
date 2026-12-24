# Encodes .demo/out/frames-<name>.txt into <name>.mp4 (2560x720, 30 fps), <name>.gif (1280 wide, 15 fps) and
# sheet-<name>.png (a contact sheet of 24 frames, to check the take without watching it).
# Usage: .\tools\demos\encode.ps1 all|edgecord|raiderflare|flaresync|edgestart|cockpitswap
param([string]$Name, [int]$Cols = 2, [int]$Rows = 12)
$ff = if ($env:FFMPEG) { $env:FFMPEG } elseif (Get-Command ffmpeg -ErrorAction SilentlyContinue) { 'ffmpeg' } else { 'C:\Program Files\ShareX\ffmpeg.exe' }
Set-Location (Join-Path (Resolve-Path "$PSScriptRoot\..\..").Path '.demo\out')
& $ff -v error -y -f concat -safe 0 -i "frames-$Name.txt" -vf "fps=30,scale=2560:720,format=yuv420p" -c:v libx264 -preset slow -crf 20 -movflags +faststart "$Name.mp4"
& $ff -v error -y -i "$Name.mp4" -vf "fps=15,scale=1280:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=192:stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle" "$Name.gif"
$dur = [double]((& $ff -i "$Name.mp4" 2>&1 | Select-String 'Duration: (\d+):(\d+):([\d.]+)').Matches[0].Groups | Select-Object -Skip 1 | ForEach-Object Value | ForEach-Object -Begin { $t = 0; $m = 3600 } -Process { $t += [double]$_ * $m; $m /= 60 } -End { $t })
& $ff -v error -y -i "$Name.mp4" -vf "fps=$($Cols*$Rows/$dur),scale=1280:-1,tile=${Cols}x$Rows" -frames:v 1 "sheet-$Name.png"
"{0}: {1:N1} s, mp4 {2:N1} MB, gif {3:N1} MB" -f $Name, $dur, ((Get-Item "$Name.mp4").Length / 1MB), ((Get-Item "$Name.gif").Length / 1MB)
