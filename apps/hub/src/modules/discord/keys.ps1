# Raidtech Edge Hub - types a message into the Discord desktop app.
# Discord's local API cannot send messages, so (like other Discord deck tools) we paste into
# the app: the hub first opens the right channel through RPC (SELECT_TEXT_CHANNEL), then asks us:
#   hub -> helper : {"id":1,"text":"hello"}     one JSON object per line
#                   {"id":2,"focus":true}       (just bring Discord to the front)
#                   {"id":3,"remember":true}    (note the app the user is in, to give it back after the next message)
#                   {"id":4,"decline":true}     (decline the incoming call: Esc in Discord)
#                   {"id":5,"open":"discord://-/channels/1/2"}   (open a link in that same Discord)
#                   "pipe":0 in each: the discord-ipc-N pipe the hub is on; the Discord that owns it is the
#                   one we act on (stable, PTB and Canary can be installed, and run, side by side)
#   helper -> hub : {"id":1,"ok":true} or {"id":1,"ok":false,"error":"..."}
# Steps: remember the foreground window and clipboard, bring Discord to the front (restoring it if
# minimized), check it really is in front, take out what the user had started to type there, paste +
# Enter, then put everything back (their draft, the clipboard whatever it held, the window).
# ASCII only.

Add-Type -AssemblyName System.Windows.Forms
Add-Type @"
using System;
using System.Runtime.InteropServices;
public static class RtWin {
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int cmd);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] public static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] public static extern bool AttachThreadInput(uint a, uint b, bool attach);
  [DllImport("kernel32.dll")] public static extern uint GetCurrentThreadId();
  [DllImport("kernel32.dll")] public static extern bool GetNamedPipeServerProcessId(IntPtr pipe, out uint pid);
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc cb, IntPtr l);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern int GetWindowTextLength(IntPtr h);
  [DllImport("user32.dll")] static extern IntPtr GetWindow(IntPtr h, uint cmd);
  [DllImport("user32.dll")] static extern int GetWindowLong(IntPtr h, int index);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, System.Text.StringBuilder s, int max);
  [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h, int attr, out int value, int size);
  delegate bool EnumProc(IntPtr h, IntPtr l);

  // The app the user was in: the topmost real window (EnumWindows goes front to back) that is not
  // one of `skip` (iCUE takes the focus when the Edge screen is touched).
  public static IntPtr LastApp(string[] skip) {
    IntPtr found = IntPtr.Zero;
    EnumWindows((h, l) => {
      if (!IsWindowVisible(h) || IsIconic(h) || GetWindowTextLength(h) == 0) return true;
      if (GetWindow(h, 4) != IntPtr.Zero) return true; // owned (dialogs, popups)
      if ((GetWindowLong(h, -20) & 0x80) != 0) return true; // tool window
      int cloaked;
      if (DwmGetWindowAttribute(h, 14, out cloaked, 4) == 0 && cloaked != 0) return true; // other desktop / hidden UWP
      var cls = new System.Text.StringBuilder(64);
      GetClassName(h, cls, 64);
      string c = cls.ToString();
      if (c == "Progman" || c == "WorkerW" || c == "Shell_TrayWnd" || c == "Shell_SecondaryTrayWnd") return true;
      uint pid;
      GetWindowThreadProcessId(h, out pid);
      string name;
      try { name = System.Diagnostics.Process.GetProcessById((int)pid).ProcessName; } catch { return true; }
      foreach (var s in skip) if (string.Equals(s, name, StringComparison.OrdinalIgnoreCase)) return true;
      found = h;
      return false;
    }, IntPtr.Zero);
    return found;
  }
}
"@
# Never given the focus back: the Edge's host (touching the widget focuses it) and input helpers.
# Discord is not skipped: if the user was in it, it stays in front.
$script:skipApps = @("iCUE", "QtWebEngineProcess", "TextInputHost", "RaidtechEdgeHub", "powershell")
[Console]::InputEncoding = [System.Text.Encoding]::UTF8
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

$script:pipe = 0
$script:ownerPipe = -1
$script:owner = $null

# Name of the Discord the hub talks to (Discord, DiscordPTB or DiscordCanary), from the pipe's owner.
function Get-DiscordName {
  if ($script:owner -and $script:ownerPipe -eq $script:pipe -and -not $script:owner.HasExited) { return $script:owner.ProcessName }
  $script:owner = $null
  $client = New-Object System.IO.Pipes.NamedPipeClientStream(".", "discord-ipc-$($script:pipe)", [System.IO.Pipes.PipeDirection]::InOut)
  try {
    $client.Connect(300)
    $ownerId = 0
    if ([RtWin]::GetNamedPipeServerProcessId($client.SafePipeHandle.DangerousGetHandle(), [ref]$ownerId)) {
      $p = Get-Process -Id $ownerId -ErrorAction Stop
      if (@("Discord", "DiscordPTB", "DiscordCanary") -contains $p.ProcessName) {
        $script:owner = $p
        $script:ownerPipe = $script:pipe
        return $p.ProcessName
      }
    }
  } catch { } finally { $client.Dispose() }
  return $null
}

function Get-DiscordProcesses {
  $name = Get-DiscordName
  $names = @("Discord", "DiscordPTB", "DiscordCanary")
  if ($name) { $names = @($name) }
  foreach ($n in $names) { Get-Process -Name $n -ErrorAction SilentlyContinue }
}

# Starting the app again with a link hands it to the one already running.
function Open-Link([string]$url) {
  if ($url -notmatch '^discord://-/channels/\d{15,25}/\d{15,25}$') { throw "invalid link" }
  $exe = Get-DiscordProcesses | ForEach-Object { $_.Path } | Where-Object { $_ } | Select-Object -First 1
  if (-not $exe) { throw "Discord app not found" }
  Start-Process -FilePath $exe -ArgumentList @("--url", "--", $url)
}

function Get-DiscordWindow {
  $p = Get-DiscordProcesses | Where-Object { $_.MainWindowHandle -ne [IntPtr]::Zero } | Select-Object -First 1
  if ($p) { return $p.MainWindowHandle }
  return [IntPtr]::Zero
}

function Set-Front([IntPtr]$h) {
  if ([RtWin]::GetForegroundWindow() -eq $h) { return $true }
  # Windows only lets the foreground process give focus away: a synthetic Alt press unlocks it.
  [RtWin]::keybd_event(0x12, 0, 0, [UIntPtr]::Zero)
  [RtWin]::keybd_event(0x12, 0, 2, [UIntPtr]::Zero)
  [void][RtWin]::SetForegroundWindow($h)
  Start-Sleep -Milliseconds 80
  if ([RtWin]::GetForegroundWindow() -eq $h) { return $true }
  # Fallback: share input state with the current foreground thread.
  $pid0 = 0
  $fgThread = [RtWin]::GetWindowThreadProcessId([RtWin]::GetForegroundWindow(), [ref]$pid0)
  $me = [RtWin]::GetCurrentThreadId()
  [void][RtWin]::AttachThreadInput($me, $fgThread, $true)
  [void][RtWin]::SetForegroundWindow($h)
  [void][RtWin]::AttachThreadInput($me, $fgThread, $false)
  Start-Sleep -Milliseconds 80
  return ([RtWin]::GetForegroundWindow() -eq $h)
}

# Camera / screen share: Discord shows its preview or source picker, so bring it in front.
function Show-Discord {
  $h = Get-DiscordWindow
  if ($h -eq [IntPtr]::Zero) { throw "Discord window not found" }
  if ([RtWin]::IsIconic($h)) { [void][RtWin]::ShowWindow($h, 9); Start-Sleep -Milliseconds 200 }
  if (-not (Set-Front $h)) { throw "cannot bring Discord to the front" }
}

# The window in front before the hub opened the channel (opening it brings Discord forward),
# and whether Discord was minimized then.
$script:remembered = [IntPtr]::Zero
$script:rememberedMinimized = $false

# Copy of everything on the clipboard (text, picture, files...), to put back later; $null when empty.
# A real copy: the object Windows gives reads the clipboard itself, and is worth nothing once it changes.
function Save-Clipboard {
  $data = [System.Windows.Forms.Clipboard]::GetDataObject()
  if ($null -eq $data) { return $null }
  $copy = New-Object System.Windows.Forms.DataObject
  $any = $false
  foreach ($format in $data.GetFormats($false)) {
    try {
      $value = $data.GetData($format, $false)
      if ($null -ne $value) { $copy.SetData($format, $false, $value); $any = $true }
    } catch { }
  }
  if ($any) { return $copy }
  return $null
}

function Restore-Clipboard($saved) {
  if ($null -eq $saved) { [System.Windows.Forms.Clipboard]::Clear() }
  else { [System.Windows.Forms.Clipboard]::SetDataObject($saved, $true, 5, 60) }
}

# Keys go to the window in front: never type into anything but Discord.
function Send-Keys([IntPtr]$h, [string]$keys, [int]$wait) {
  if ([RtWin]::GetForegroundWindow() -ne $h) { throw "Discord lost the focus" }
  [System.Windows.Forms.SendKeys]::SendWait($keys)
  Start-Sleep -Milliseconds $wait
}

function Send-Message([string]$text) {
  $h = Get-DiscordWindow
  if ($h -eq [IntPtr]::Zero) { throw "Discord window not found" }
  $previous = $script:remembered
  $wasMinimized = $script:rememberedMinimized -or [RtWin]::IsIconic($h)
  $script:remembered = [IntPtr]::Zero
  $script:rememberedMinimized = $false
  if ($previous -eq [IntPtr]::Zero) { $previous = [RtWin]::LastApp($script:skipApps) }
  $savedClip = Save-Clipboard
  $draft = $null
  try {
    if ($wasMinimized) { [void][RtWin]::ShowWindow($h, 9); Start-Sleep -Milliseconds 250 }
    if (-not (Set-Front $h)) { throw "cannot bring Discord to the front" }
    Start-Sleep -Milliseconds 150
    # A message the user had started there would go out with ours: cut it, it comes back after.
    [System.Windows.Forms.Clipboard]::Clear()
    Send-Keys $h "^a" 30
    Send-Keys $h "^x" 100
    if ([System.Windows.Forms.Clipboard]::ContainsText()) { $draft = Save-Clipboard }
    [System.Windows.Forms.Clipboard]::SetText($text)
    Send-Keys $h "^v" 60
    Send-Keys $h "{ENTER}" 120
    if ($null -ne $draft) {
      Restore-Clipboard $draft
      Send-Keys $h "^v" 100
      $draft = $null
    }
  } catch {
    if ($null -ne $draft) { throw "draft left in the clipboard" }
    throw
  } finally {
    # Something failed with the draft in our hands: the clipboard keeps it, so it is not lost.
    try { if ($null -ne $draft) { Restore-Clipboard $draft } else { Restore-Clipboard $savedClip } } catch { }
    if ($wasMinimized) { [void][RtWin]::ShowWindow($h, 6) }
    if ($previous -ne [IntPtr]::Zero -and $previous -ne $h) { [void](Set-Front $previous) }
  }
}

# Incoming call: RPC cannot decline it, but Discord's own shortcut does (Esc while it rings).
# Same dance as Send-Message: Discord in front just long enough, then everything put back.
function Decline-Call {
  $h = Get-DiscordWindow
  if ($h -eq [IntPtr]::Zero) { throw "Discord window not found" }
  $previous = [RtWin]::LastApp($script:skipApps)
  $wasMinimized = [RtWin]::IsIconic($h)
  try {
    if ($wasMinimized) { [void][RtWin]::ShowWindow($h, 9); Start-Sleep -Milliseconds 250 }
    if (-not (Set-Front $h)) { throw "cannot bring Discord to the front" }
    Start-Sleep -Milliseconds 150
    if ([RtWin]::GetForegroundWindow() -ne $h) { throw "Discord lost the focus" }
    [System.Windows.Forms.SendKeys]::SendWait("{ESC}")
    Start-Sleep -Milliseconds 120
  } finally {
    if ($wasMinimized) { [void][RtWin]::ShowWindow($h, 6) }
    if ($previous -ne [IntPtr]::Zero -and $previous -ne $h) { [void](Set-Front $previous) }
  }
}

while ($true) {
  $line = [Console]::In.ReadLine()
  if ($null -eq $line) { break }
  $id = $null
  try {
    $msg = $line | ConvertFrom-Json
    $id = $msg.id
    if ($null -ne $msg.pipe) { $script:pipe = [int]$msg.pipe }
    if ($msg.remember) {
      $script:remembered = [RtWin]::LastApp($script:skipApps)
      $d = Get-DiscordWindow
      $script:rememberedMinimized = ($d -ne [IntPtr]::Zero) -and [RtWin]::IsIconic($d)
    }
    elseif ($msg.focus) { Show-Discord }
    elseif ($msg.decline) { Decline-Call }
    elseif ($msg.open) { Open-Link ([string]$msg.open) }
    else { Send-Message ([string]$msg.text) }
    $out = @{ id = $id; ok = $true }
  } catch {
    $out = @{ id = $id; ok = $false; error = $_.Exception.Message }
  }
  [Console]::Out.WriteLine(($out | ConvertTo-Json -Compress))
  [Console]::Out.Flush()
}
