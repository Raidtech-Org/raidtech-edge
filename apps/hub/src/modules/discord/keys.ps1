# Raidtech Edge Hub - types a message into the Discord desktop app.
# Discord's local API cannot send messages, so (like other Discord deck tools) we paste into
# the app: the hub first opens the right channel through RPC (SELECT_TEXT_CHANNEL), then asks us:
#   hub -> helper : {"id":1,"text":"hello","back":true}  one JSON object per line
#                   {"id":2,"focus":true}               (just bring Discord to the front)
#                   {"id":3,"remember":true}            (note the window in front, to give it back after the next message)
#   helper -> hub : {"id":1,"ok":true} or {"id":1,"ok":false,"error":"..."}
# Steps: remember the foreground window and clipboard, bring Discord to the front (restoring it if
# minimized), check it really is in front, paste + Enter, then put everything back.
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
}
"@
[Console]::InputEncoding = [System.Text.Encoding]::UTF8
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

function Get-DiscordWindow {
  $p = Get-Process -Name Discord, DiscordPTB, DiscordCanary -ErrorAction SilentlyContinue |
    Where-Object { $_.MainWindowHandle -ne [IntPtr]::Zero } | Select-Object -First 1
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

function Send-Message([string]$text, [bool]$back) {
  $h = Get-DiscordWindow
  if ($h -eq [IntPtr]::Zero) { throw "Discord window not found" }
  $previous = $script:remembered
  $wasMinimized = $script:rememberedMinimized -or [RtWin]::IsIconic($h)
  $script:remembered = [IntPtr]::Zero
  $script:rememberedMinimized = $false
  if ($previous -eq [IntPtr]::Zero) { $previous = [RtWin]::GetForegroundWindow() }
  $savedClip = $null
  try { if ([System.Windows.Forms.Clipboard]::ContainsText()) { $savedClip = [System.Windows.Forms.Clipboard]::GetText() } } catch { }
  try {
    if ($wasMinimized) { [void][RtWin]::ShowWindow($h, 9); Start-Sleep -Milliseconds 250 }
    if (-not (Set-Front $h)) { throw "cannot bring Discord to the front" }
    Start-Sleep -Milliseconds 150
    [System.Windows.Forms.Clipboard]::SetText($text)
    # Never type into anything else: check again right before pasting.
    if ([RtWin]::GetForegroundWindow() -ne $h) { throw "Discord lost the focus" }
    [System.Windows.Forms.SendKeys]::SendWait("^v")
    Start-Sleep -Milliseconds 60
    [System.Windows.Forms.SendKeys]::SendWait("{ENTER}")
    Start-Sleep -Milliseconds 120
    if ($back -and [RtWin]::GetForegroundWindow() -eq $h) {
      # The hub opened this channel to type into it: go back to the page Discord showed before
      # (Navigate back = Alt+Left, which only works once the message box lost the focus).
      [System.Windows.Forms.SendKeys]::SendWait("{ESC}")
      Start-Sleep -Milliseconds 60
      [System.Windows.Forms.SendKeys]::SendWait("%{LEFT}")
      Start-Sleep -Milliseconds 120
    }
  } finally {
    try {
      if ($null -ne $savedClip) { [System.Windows.Forms.Clipboard]::SetText($savedClip) } else { [System.Windows.Forms.Clipboard]::Clear() }
    } catch { }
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
    if ($msg.remember) {
      $script:remembered = [RtWin]::GetForegroundWindow()
      $d = Get-DiscordWindow
      $script:rememberedMinimized = ($d -ne [IntPtr]::Zero) -and [RtWin]::IsIconic($d)
    }
    elseif ($msg.focus) { Show-Discord }
    else { Send-Message ([string]$msg.text) ([bool]$msg.back) }
    $out = @{ id = $id; ok = $true }
  } catch {
    $out = @{ id = $id; ok = $false; error = $_.Exception.Message }
  }
  [Console]::Out.WriteLine(($out | ConvertTo-Json -Compress))
  [Console]::Out.Flush()
}
