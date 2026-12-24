# Tries the hub's window placement (apps/hub/src/screen/WindowPlacer.cs) on real windows: `pnpm test:windows`.
# Opens its own windows, never touches another one, closes them all. See README.md.
#   -Apps   also a browser (its own empty profile), the console, Calculator
#   -Drag   only the drag and drop, the mouse played (the real one is not touched)
#   -Mouse  only the drag and drop, with the real mouse for a few seconds: leave it alone meanwhile
param([switch]$Apps, [switch]$Drag, [switch]$Mouse, [string]$Shots)
$ErrorActionPreference = 'Stop'
$src = Resolve-Path "$PSScriptRoot\..\..\apps\hub\src\screen"
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
# EdgeMonitor (which screen is the Xeneon) lives with the WebView2 window: only its text is taken from there.
$edgeCs = Get-Content "$src\EdgeScreen.cs" -Raw
$monitor = "using System; using System.Runtime.InteropServices; using System.Windows.Forms;`n" + $edgeCs.Substring($edgeCs.IndexOf('public static class EdgeMonitor'))
$placerCs = Get-Content "$src\WindowPlacer.cs" -Raw
$log = @"
public class PlacerLog {
  public readonly System.Collections.Concurrent.ConcurrentQueue<string> Lines = new System.Collections.Concurrent.ConcurrentQueue<string>();
  public readonly System.Collections.Generic.List<string> Zones = new System.Collections.Generic.List<string>();
  public PlacerLog(WindowPlacer p) { p.Send = s => Lines.Enqueue(s); p.Zone = (v, hot) => { lock (Zones) Zones.Add((v ? "shown" : "hidden") + (hot ? "+hot" : "")); }; }
}
public static class Played {
  public static volatile int X, Y;
  public static void Use(WindowPlacer p) { p.Cursor = () => new WindowPlacer.POINT { X = X, Y = Y }; }
}
public static class W {
  [System.Runtime.InteropServices.StructLayout(System.Runtime.InteropServices.LayoutKind.Sequential)] public struct RECT { public int L, T, R, B; }
  [System.Runtime.InteropServices.DllImport("user32.dll")] static extern bool GetWindowRect(System.IntPtr h, out RECT r);
  [System.Runtime.InteropServices.DllImport("user32.dll")] static extern bool GetClientRect(System.IntPtr h, out RECT r);
  [System.Runtime.InteropServices.DllImport("user32.dll")] static extern int GetWindowLong(System.IntPtr h, int i);
  [System.Runtime.InteropServices.DllImport("user32.dll")] public static extern bool IsWindow(System.IntPtr h);
  [System.Runtime.InteropServices.DllImport("user32.dll")] public static extern bool IsZoomed(System.IntPtr h);
  [System.Runtime.InteropServices.DllImport("user32.dll")] public static extern bool IsIconic(System.IntPtr h);
  [System.Runtime.InteropServices.DllImport("user32.dll")] public static extern bool ShowWindow(System.IntPtr h, int c);
  [System.Runtime.InteropServices.DllImport("user32.dll")] public static extern bool SetWindowPos(System.IntPtr h, System.IntPtr a, int x, int y, int w, int hh, uint f);
  [System.Runtime.InteropServices.DllImport("user32.dll")] public static extern bool PostMessage(System.IntPtr h, uint m, System.IntPtr w, System.IntPtr l);
  [System.Runtime.InteropServices.DllImport("user32.dll")] public static extern System.IntPtr SendMessage(System.IntPtr h, uint m, System.IntPtr w, System.IntPtr l);
  [System.Runtime.InteropServices.DllImport("user32.dll")] public static extern System.IntPtr GetForegroundWindow();
  [System.Runtime.InteropServices.DllImport("user32.dll")] static extern bool PrintWindow(System.IntPtr h, System.IntPtr dc, uint f);
  [System.Runtime.InteropServices.DllImport("user32.dll")] public static extern System.IntPtr SetThreadDpiAwarenessContext(System.IntPtr c);
  [System.Runtime.InteropServices.DllImport("user32.dll")] public static extern void mouse_event(uint f, int x, int y, int d, System.UIntPtr e);
  [System.Runtime.InteropServices.DllImport("user32.dll")] public static extern void keybd_event(byte vk, byte s, uint f, System.UIntPtr e);
  public static RECT Rect(System.IntPtr h) { RECT r; GetWindowRect(h, out r); return r; }
  // Place, size, frame, topmost, maximized, minimized: what must come back.
  public static string Of(System.IntPtr h) { var r = Rect(h); return r.L + "," + r.T + " " + (r.R - r.L) + "x" + (r.B - r.T) + " st=" + (GetWindowLong(h, -16) & 0xCF0000).ToString("X") + " ex=" + (GetWindowLong(h, -20) & 0x20309).ToString("X") + (IsZoomed(h) ? " max" : "") + (IsIconic(h) ? " min" : ""); }
  public static string Size(System.IntPtr h) { RECT c; GetClientRect(h, out c); return (c.R - c.L) + "x" + (c.B - c.T); }
  public static void Shot(System.IntPtr h, string file) {
    var r = Rect(h);
    using (var b = new System.Drawing.Bitmap(r.R - r.L, r.B - r.T)) {
      using (var g = System.Drawing.Graphics.FromImage(b)) { var dc = g.GetHdc(); PrintWindow(h, dc, 2); g.ReleaseHdc(dc); }
      b.Save(file);
    }
  }
}
"@
# One compilation: the "using" lines of the three first.
$using = ($placerCs -split "`n" | Where-Object { $_ -match '^using ' }) -join "`n"
$body = ($placerCs -split "`n" | Where-Object { $_ -notmatch '^using ' }) -join "`n"
$monBody = ($monitor -split "`n" | Select-Object -Skip 1) -join "`n"
Add-Type -ReferencedAssemblies System.Windows.Forms, System.Drawing -TypeDefinition "$using`n$body`n$monBody`n$log"

$screen = [EdgeMonitor]::Find()
if (-not $screen) { "No XENEON EDGE here (nor a 2560x720 screen): nothing to test on."; exit 1 }
[void][W]::SetThreadDpiAwarenessContext([IntPtr](-4))
$b = $screen.Bounds
$tmp = Join-Path $env:TEMP "raidtech-window-test"; New-Item -ItemType Directory -Force $tmp | Out-Null
$journal = Join-Path $tmp "placed-window.txt"
$script:failed = 0; $script:seq = 0; $script:opened = @()

function Check([string]$what, [bool]$ok, [string]$detail = '') {
  if (-not $ok) { $script:failed++ }
  "{0} {1}{2}" -f $(if ($ok) { 'ok  ' } else { 'FAIL' }), $what, $(if ($detail -and -not $ok) { " ($detail)" } else { '' })
}
function New-Placer {
  $p = New-Object WindowPlacer $journal
  $script:log = New-Object PlacerLog $p
  $p.Start(); $p.SetEdge($screen.DeviceName, $false)
  return $p
}
# Sends a command and waits for its answer.
function Ask($p, [string]$op, [string]$window = '', [string]$text = '') {
  $id = ++$script:seq
  $p.Command($id, $op, $window, $text)
  $until = (Get-Date).AddSeconds(12)
  while ((Get-Date) -lt $until) {
    $line = $null
    while ($script:log.Lines.TryDequeue([ref]$line)) { if ($line -like 'win *') { $m = $line.Substring(4) | ConvertFrom-Json; if ($m.id -eq $id) { return $m } else { $script:events += $m } } }
    Start-Sleep -Milliseconds 20
  }
  throw "$op : no answer"
}
function Wait-Event([string]$name, [int]$ms = 3000) {
  $until = (Get-Date).AddMilliseconds($ms)
  while ((Get-Date) -lt $until) {
    $line = $null
    while ($script:log.Lines.TryDequeue([ref]$line)) { if ($line -like 'win *') { $m = $line.Substring(4) | ConvertFrom-Json; if ($m.event -eq $name) { return $m } } }
    Start-Sleep -Milliseconds 20
  }
}
function Open-Test([string]$what, [int]$x = 300, [int]$y = 200) {
  $script:opened += Start-Process powershell.exe -PassThru -WindowStyle Hidden "-NoProfile -ExecutionPolicy Bypass -STA -File `"$PSScriptRoot\targets.ps1`" -What $what -X $x -Y $y"
}
function Find-Window($p, [string]$title, [int]$seconds = 12) {
  $until = (Get-Date).AddSeconds($seconds)
  while ((Get-Date) -lt $until) {
    $w = (Ask $p 'list').data | Where-Object { $_.title -like $title } | Select-Object -First 1
    if ($w) { return $w }
    Start-Sleep -Milliseconds 200
  }
  throw "window '$title' did not open"
}
# There and back: it covers the screen, has no frame left, and comes back as it was.
function Test-Round($p, $w, [string]$name, [bool]$fills = $true) {
  $h = [IntPtr][long]$w.id; $before = [W]::Of($h); $front = [W]::GetForegroundWindow()
  $r = Ask $p 'place' $w.id
  if ($r.error) { Check "$name : placed" $false $r.error; return }
  $now = [W]::Rect($h)
  Check "$name : covers the Xeneon" ($r.data.filled -eq $fills -and (-not $fills -or ($now.L -le $b.Left -and $now.T -le $b.Top -and $now.R -ge $b.Right -and $now.B -ge $b.Bottom))) "$([W]::Of($h)), filled=$($r.data.filled)"
  # A menu bar (about 20 px) belongs to the window, not to its frame: it stays.
  $size = [W]::Size($h) -split "x"
  if ($fills) { Check "$name : its content is as big as the screen" ([int]$size[0] -eq $b.Width -and [int]$size[1] -ge $b.Height - 24) ($size -join "x") }
  # Someone may be using the PC meanwhile: only the window itself taking the focus from
  # another one is a fault (with no window focused, just after a minimize, Windows gives it to the one that opens).
  Check "$name : it did not take the focus" ($front -eq [IntPtr]::Zero -or $front -eq $h -or [W]::GetForegroundWindow() -ne $h) "the focus was on window $front"
  if ($Shots) { New-Item -ItemType Directory -Force $Shots | Out-Null; Start-Sleep -Milliseconds 300; [W]::Shot($h, (Join-Path (Resolve-Path $Shots) "$name.png")) }
  Check "$name : back" (-not (Ask $p 'back').error)
  Start-Sleep -Milliseconds 150
  Check "$name : exactly as it was" ([W]::Of($h) -eq $before) "$before -> $([W]::Of($h))"
}

# The drag and drop. With the real mouse, or played: the window is moved, and says so as Windows does.
function Test-Drag($p) {
  Open-Test plain 1200 300
  $w = Find-Window $p 'Window test: plain'; $h = [IntPtr][long]$w.id
  [void](Ask $p 'drop' '' 'Drop here to fill the Xeneon')
  # Marked as made from a touch (0xFF5157xx): a hub running here with "Keep the mouse off the Xeneon" lets them through.
  $touch = [UIntPtr][uint32]4283520768
  $v = [System.Windows.Forms.SystemInformation]::VirtualScreen
  if (-not $Mouse) { [Played]::Use($p) }
  # Absolute, over every screen: SetCursorPos would go through that hub's fence without the mark.
  function Move-Mouse([int]$mx, [int]$my) {
    if ($Mouse) { [W]::mouse_event(0xC001, [Math]::Ceiling(($mx - $v.Left) * 65536 / $v.Width), [Math]::Ceiling(($my - $v.Top) * 65536 / $v.Height), 0, $touch) }
    else { [Played]::X = $mx; [Played]::Y = $my }
  }
  function Move-Window([int[]]$to, [switch]$Escape) {
    [void][W]::SetWindowPos($h, [IntPtr](-1), 0, 0, 0, 0, 0x13); [void][W]::SetWindowPos($h, [IntPtr](-2), 0, 0, 0, 0, 0x13)
    $r = [W]::Rect($h); $x = $r.L + 200; $y = $r.T + 14
    Move-Mouse $x $y; Start-Sleep -Milliseconds 80
    if ($Mouse) { [W]::mouse_event(2, 0, 0, 0, $touch) } else { [void][W]::SendMessage($h, 0x8001, [IntPtr]::Zero, [IntPtr]::Zero) }
    Start-Sleep -Milliseconds 80
    for ($i = 1; $i -le 20; $i++) {
      $nx = [int]($x + ($to[0] - $x) * $i / 20); $ny = [int]($y + ($to[1] - $y) * $i / 20)
      Move-Mouse $nx $ny
      if (-not $Mouse) { [void][W]::SetWindowPos($h, [IntPtr]::Zero, $r.L + $nx - $x, $r.T + $ny - $y, 0, 0, 0x15) }
      Start-Sleep -Milliseconds 20
    }
    Start-Sleep -Milliseconds 150
    if ($Escape) {
      if ($Mouse) { [W]::keybd_event(27, 0, 0, [UIntPtr]::Zero); [W]::keybd_event(27, 0, 2, [UIntPtr]::Zero); Start-Sleep -Milliseconds 100 }
      else { [void][W]::SetWindowPos($h, [IntPtr]::Zero, $r.L, $r.T, 0, 0, 0x15) } # what Windows does
    }
    if ($Mouse) { [W]::mouse_event(4, 0, 0, 0, $touch) } else { [void][W]::SendMessage($h, 0x8002, [IntPtr]::Zero, [IntPtr]::Zero) }
  }
  $before = [W]::Of($h); $mid = @(($b.Left + $b.Width / 2), ($b.Top + $b.Height / 2))
  $script:log.Zones.Clear(); Move-Window $mid
  $e = Wait-Event 'dropped' 4000
  Check 'dropped on the Xeneon: it fills it' ($e.window.filled -eq $true) ([W]::Of($h))
  Check 'the drop zone lit up, then went' (($script:log.Zones -contains 'shown+hot') -and $script:log.Zones[-1] -eq 'hidden') ($script:log.Zones -join ' ')
  [void](Ask $p 'back'); Start-Sleep -Milliseconds 150
  Check 'back where the drag took it' ([W]::Of($h) -eq $before) "$before -> $([W]::Of($h))"
  $script:log.Zones.Clear(); Move-Window $mid -Escape
  Check 'Escape cancels the drop' (($script:log.Zones -contains 'shown+hot') -and -not (Wait-Event 'dropped' 800)) "$([W]::Of($h)) $($script:log.Zones -join ' ')"
  $script:log.Zones.Clear(); Move-Window @(1500, 500)
  Check 'dragged elsewhere: no zone, no drop' (-not (Wait-Event 'dropped' 800) -and $script:log.Zones -notcontains 'shown') ($script:log.Zones -join ' ')
  $script:log.Zones.Clear(); Move-Window @(($b.Left + 700), ($b.Top - 60))
  Check 'let go beside the Xeneon: the zone showed, no drop' (-not (Wait-Event 'dropped' 800) -and ($script:log.Zones -contains 'shown') -and $script:log.Zones[-1] -eq 'hidden') ($script:log.Zones -join ' ')
  [void](Ask $p 'drop')
  $script:log.Zones.Clear(); Move-Window $mid
  Check 'turned off: a window dropped there is left alone' (-not (Wait-Event 'dropped' 800) -and $script:log.Zones.Count -eq 0)
}

$p = New-Placer
try {
  if ($Drag -or $Mouse) { Test-Drag $p; return }
  foreach ($t in 'plain', 'gl', 'dialog', 'limited') { Open-Test $t }
  Start-Sleep -Seconds 3 # they all take the focus as they open
  $plain = Find-Window $p 'Window test: plain'; $h = [IntPtr][long]$plain.id
  Check 'list: the program, its icon' ($plain.app -and $plain.icon -and $plain.exe) ($plain | ConvertTo-Json -Compress)
  $script:start = [W]::Of($h)
  Test-Round $p $plain 'plain'
  Test-Round $p (Find-Window $p 'Window test: gl') 'opengl'
  Test-Round $p (Find-Window $p 'Window test: dialog') 'dialog'
  $limited = Find-Window $p 'Window test: limited'
  Test-Round $p $limited 'limited' $false

  [void][W]::ShowWindow($h, 3); Start-Sleep -Milliseconds 400
  Test-Round $p $plain 'maximized'
  [void][W]::ShowWindow($h, 1); [void][W]::ShowWindow($h, 6); Start-Sleep -Milliseconds 400
  Test-Round $p $plain 'minimized'
  [void][W]::ShowWindow($h, 9); Start-Sleep -Milliseconds 300
  Check 'minimized, back, then opened: its own place' ([W]::Of($h) -eq $script:start) "$script:start -> $([W]::Of($h))"
  [void][W]::SetWindowPos($h, [IntPtr](-1), 0, 0, 0, 0, 0x13)
  Test-Round $p $plain 'topmost'
  [void][W]::SetWindowPos($h, [IntPtr](-2), 0, 0, 0, 0, 0x13)

  # Two in a row: the first goes back by itself.
  $before = [W]::Of($h)
  [void](Ask $p 'place' $plain.id); [void](Ask $p 'place' (Find-Window $p 'Window test: gl').id)
  Check 'a second window: the first is back' ([W]::Of($h) -eq $before) ([W]::Of($h))
  # Minimized, moved away, closed while there.
  [void](Ask $p 'place' $plain.id); [void][W]::ShowWindow($h, 6)
  Check 'minimized: the hub is told' ((Wait-Event 'gone').reason -eq 'minimized')
  [void][W]::ShowWindow($h, 9); Start-Sleep -Milliseconds 300
  Check 'minimized, then opened again: its own place' ([W]::Of($h) -eq $before) "$before -> $([W]::Of($h))"
  [void](Ask $p 'place' $plain.id); [void][W]::SetWindowPos($h, [IntPtr]::Zero, 200, 200, 0, 0, 0x15)
  Check 'moved off: the hub is told, its frame is back' ((Wait-Event 'gone').reason -eq 'moved' -and [W]::Of($h) -match 'st=CF0000') ([W]::Of($h))
  # The helper killed: the next one gives the window back from the file.
  $was = [W]::Of($h)
  $kill = Start-Process powershell.exe -PassThru -WindowStyle Hidden "-NoProfile -ExecutionPolicy Bypass -STA -File `"$PSScriptRoot\place-and-hang.ps1`" -Window $($plain.id) -Journal `"$tmp\killed.txt`""
  $until = (Get-Date).AddSeconds(12); while (-not (Test-Path "$tmp\killed.txt.ready") -and (Get-Date) -lt $until) { Start-Sleep -Milliseconds 100 }
  Stop-Process -Id $kill.Id -Force; Remove-Item "$tmp\killed.txt.ready" -ErrorAction SilentlyContinue
  Check 'helper killed: the window is still there, no frame' ([W]::Of($h) -notmatch 'st=CF') ([W]::Of($h))
  powershell.exe -NoProfile -ExecutionPolicy Bypass -STA -File "$src\screen.ps1" -Recover -Journal "$tmp\killed.txt"
  Check 'helper killed: recovered from the file' ([W]::Of($h) -eq $was -and -not (Test-Path "$tmp\killed.txt")) "$was -> $([W]::Of($h))"
  # Unplugged (the hub's window is told there is no screen left), then closed.
  [void](Ask $p 'place' $plain.id); $p.SetEdge($null, $false)
  Check 'unplugged: given back' ((Wait-Event 'gone').reason -eq 'screen' -and [W]::Of($h) -eq $was) ([W]::Of($h))
  $p.SetEdge($screen.DeviceName, $false)
  [void](Ask $p 'place' $plain.id); [void][W]::PostMessage($h, 0x10, [IntPtr]::Zero, [IntPtr]::Zero)
  Check 'closed: the hub is told' ((Wait-Event 'gone').reason -eq 'closed')
  Check 'a closed window is refused' ((Ask $p 'place' $plain.id).error -eq 'gone')
  Test-Drag $p
  # Stopping gives back what is there.
  $lh = [IntPtr][long]$limited.id; $before = [W]::Of($lh); [void](Ask $p 'place' $limited.id); $p.Stop(); Start-Sleep -Milliseconds 100
  Check 'the hub stops: given back' ([W]::Of($lh) -eq $before) ([W]::Of($lh))

  if ($Apps) {
    $edgeExe = "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe"
    $calcOpen = [bool](Get-Process CalculatorApp -ErrorAction SilentlyContinue)
    if (Test-Path $edgeExe) { Start-Process $edgeExe "--user-data-dir=`"$tmp\edge`" --no-first-run --no-default-browser-check `"data:text/html,<title>Window test browser</title><body style=background:teal>`"" }
    Start-Process conhost.exe 'cmd.exe /k title Window test console'
    if (-not $calcOpen) { Start-Process calc.exe }
    foreach ($a in @(@('browser', 'Window test browser*', $true), @('console', 'Window test console*', $false), @('store app', 'Calc*', $true))) {
      if ($a[0] -eq 'store app' -and $calcOpen) { 'skip store app: Calculator was already open'; continue }
      $w = Find-Window $p $a[1]
      Test-Round $p $w $a[0] $a[2]
      [void][W]::PostMessage([IntPtr][long]$w.id, 0x10, [IntPtr]::Zero, [IntPtr]::Zero)
    }
  }
} finally {
  $p.Stop()
  foreach ($o in $script:opened) { if (-not $o.HasExited) { Stop-Process -Id $o.Id -Force -ErrorAction SilentlyContinue } }
  if ($script:failed) { "$($script:failed) failed" } else { 'all passed' }
}
if ($script:failed) { exit 1 }
