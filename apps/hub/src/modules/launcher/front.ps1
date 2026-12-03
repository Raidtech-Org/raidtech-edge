# Raidtech Edge Hub - brings an app the launcher just opened to the front.
# The hub runs in the background and the Edge's touch focuses iCUE, so Windows refuses to give
# the focus to the app: it opens behind the current window (or only flashes in the taskbar).
#   hub -> helper : {"id":1,"focus":true,"hints":["Discord"],"aumid":"...","classes":[]}
#                   {"id":2,"snap":true}                              note the windows open now
#                   {"id":3,"raise":true,"hints":["Discord"],"aumid":"...","classes":[],"ms":8000}
#   helper -> hub : {"id":1,"ok":true} or {"id":1,"ok":false,"error":"..."}
# "focus": the app is already open (a window of one of the `hints` processes, with that
# AppUserModelID or of one of those window `classes`): put it in front, the hub then does not launch it.
# "raise" waits for the app's window after a launch: a window that was not there at "snap" time,
# or one of the app's windows, then puts it in front.
# ASCII only.

Add-Type @"
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
public static class RtFront {
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int cmd);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] public static extern bool BringWindowToTop(IntPtr h);
  [DllImport("user32.dll")] public static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] public static extern bool AttachThreadInput(uint a, uint b, bool attach);
  [DllImport("kernel32.dll")] public static extern uint GetCurrentThreadId();
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc cb, IntPtr l);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern int GetWindowTextLength(IntPtr h);
  [DllImport("user32.dll")] static extern IntPtr GetWindow(IntPtr h, uint cmd);
  [DllImport("user32.dll")] static extern int GetWindowLong(IntPtr h, int index);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, System.Text.StringBuilder s, int max);
  [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h, int attr, out int value, int size);
  delegate bool EnumProc(IntPtr h, IntPtr l);

  [ComImport, Guid("886D8EEB-8CF2-4446-8D02-CDBA1DBDCF99"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IPropertyStore {
    [PreserveSig] int GetCount(out uint c);
    [PreserveSig] int GetAt(uint i, out PropKey k);
    [PreserveSig] int GetValue(ref PropKey k, out PropVariant v);
    [PreserveSig] int SetValue(ref PropKey k, ref PropVariant v);
    [PreserveSig] int Commit();
  }
  [StructLayout(LayoutKind.Sequential, Pack = 4)] struct PropKey { public Guid fmtid; public uint pid; }
  [StructLayout(LayoutKind.Explicit)] struct PropVariant { [FieldOffset(0)] public ushort vt; [FieldOffset(8)] public IntPtr p; [FieldOffset(8)] public long pad1; [FieldOffset(16)] public long pad2; }
  [DllImport("shell32.dll")] static extern int SHGetPropertyStoreForWindow(IntPtr h, ref Guid iid, [MarshalAs(UnmanagedType.Interface)] out IPropertyStore ps);
  [DllImport("ole32.dll")] static extern int PropVariantClear(ref PropVariant v);

  // AppUserModelID of a window (set on Store apps' frame windows and by some desktop apps).
  public static string Aumid(IntPtr h) {
    try {
      Guid iid = typeof(IPropertyStore).GUID;
      IPropertyStore ps;
      if (SHGetPropertyStoreForWindow(h, ref iid, out ps) != 0 || ps == null) return null;
      try {
        PropKey key = new PropKey { fmtid = new Guid("9F4C2855-9F79-4B39-A8D0-E1D42DE1D5F3"), pid = 5 };
        PropVariant v;
        if (ps.GetValue(ref key, out v) != 0) return null;
        string s = (v.vt == 31 && v.p != IntPtr.Zero) ? Marshal.PtrToStringUni(v.p) : null;
        PropVariantClear(ref v);
        return s;
      } finally { Marshal.ReleaseComObject(ps); }
    } catch { return null; }
  }

  // Real app windows, front to back (no tool windows, popups, hidden or cloaked windows, desktop or taskbar).
  public static List<IntPtr> AppWindows() {
    var list = new List<IntPtr>();
    EnumWindows((h, l) => {
      if (!IsWindowVisible(h) || GetWindowTextLength(h) == 0) return true;
      if (GetWindow(h, 4) != IntPtr.Zero) return true;
      if ((GetWindowLong(h, -20) & 0x80) != 0) return true;
      int cloaked;
      if (DwmGetWindowAttribute(h, 14, out cloaked, 4) == 0 && cloaked != 0 && !IsIconic(h)) return true;
      var cls = new System.Text.StringBuilder(64);
      GetClassName(h, cls, 64);
      string c = cls.ToString();
      if (c == "Progman" || c == "WorkerW" || c == "Shell_TrayWnd" || c == "Shell_SecondaryTrayWnd") return true;
      list.Add(h);
      return true;
    }, IntPtr.Zero);
    return list;
  }

  [DllImport("kernel32.dll")] static extern IntPtr OpenProcess(uint access, bool inherit, uint pid);
  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern int GetApplicationUserModelId(IntPtr process, ref uint length, System.Text.StringBuilder id);

  // AppUserModelID of the window's process (packaged desktop apps: their windows often carry none).
  public static string ProcessAumid(IntPtr h) {
    uint pid;
    GetWindowThreadProcessId(h, out pid);
    IntPtr p = OpenProcess(0x1000 /* QUERY_LIMITED_INFORMATION */, false, pid);
    if (p == IntPtr.Zero) return null;
    try {
      uint len = 512;
      var sb = new System.Text.StringBuilder((int)len);
      return GetApplicationUserModelId(p, ref len, sb) == 0 ? sb.ToString() : null;
    } finally { CloseHandle(p); }
  }

  public static string ClassName(IntPtr h) {
    var cls = new System.Text.StringBuilder(128);
    GetClassName(h, cls, 128);
    return cls.ToString();
  }

  public static string ProcessName(IntPtr h) {
    uint pid;
    GetWindowThreadProcessId(h, out pid);
    try { return System.Diagnostics.Process.GetProcessById((int)pid).ProcessName; } catch { return ""; }
  }
}
"@
[Console]::InputEncoding = [System.Text.Encoding]::UTF8
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

# Never "the app": the Edge's host and input helpers.
$script:skipApps = @("iCUE", "QtWebEngineProcess", "TextInputHost", "RaidtechEdgeHub", "powershell", "node")
$script:before = @{}

function Test-Skip([IntPtr]$h) {
  $name = [RtFront]::ProcessName($h)
  return (-not $name) -or ($script:skipApps -contains $name)
}

function Set-Front([IntPtr]$h) {
  if ([RtFront]::IsIconic($h)) { [void][RtFront]::ShowWindow($h, 9); Start-Sleep -Milliseconds 150 }
  if ([RtFront]::GetForegroundWindow() -eq $h) { return $true }
  # Windows only lets the foreground process give focus away: a synthetic Alt press unlocks it.
  [RtFront]::keybd_event(0x12, 0, 0, [UIntPtr]::Zero)
  [RtFront]::keybd_event(0x12, 0, 2, [UIntPtr]::Zero)
  [void][RtFront]::SetForegroundWindow($h)
  [void][RtFront]::BringWindowToTop($h)
  Start-Sleep -Milliseconds 80
  if ([RtFront]::GetForegroundWindow() -eq $h) { return $true }
  # Fallback: share input state with the current foreground thread.
  $pid0 = 0
  $fgThread = [RtFront]::GetWindowThreadProcessId([RtFront]::GetForegroundWindow(), [ref]$pid0)
  $me = [RtFront]::GetCurrentThreadId()
  [void][RtFront]::AttachThreadInput($me, $fgThread, $true)
  [void][RtFront]::SetForegroundWindow($h)
  [void][RtFront]::BringWindowToTop($h)
  [void][RtFront]::AttachThreadInput($me, $fgThread, $false)
  Start-Sleep -Milliseconds 80
  return ([RtFront]::GetForegroundWindow() -eq $h)
}

function Test-Ours([IntPtr]$h, [string[]]$hints, [string]$aumid, [string[]]$classes) {
  if ($classes.Count -gt 0 -and $classes -contains [RtFront]::ClassName($h)) { return $true }
  if ($hints.Count -gt 0 -and $hints -contains [RtFront]::ProcessName($h)) { return $true }
  if ($aumid -and (([RtFront]::Aumid($h) -eq $aumid) -or ([RtFront]::ProcessAumid($h) -eq $aumid))) { return $true }
  return $false
}

# Already open: its frontmost window (restored if minimized) comes in front.
function Invoke-Focus([string[]]$hints, [string]$aumid, [string[]]$classes) {
  if ($hints.Count -eq 0 -and -not $aumid -and $classes.Count -eq 0) { throw "not open" }
  foreach ($h in [RtFront]::AppWindows()) {
    if (Test-Ours $h $hints $aumid $classes) {
      if (Set-Front $h) { return }
      throw "cannot bring it to the front"
    }
  }
  throw "not open"
}

function Invoke-Raise([string[]]$hints, [string]$aumid, [string[]]$classes, [int]$ms) {
  $start = [DateTime]::UtcNow
  $snapFront = $script:snapFront
  while ((([DateTime]::UtcNow) - $start).TotalMilliseconds -lt $ms) {
    $elapsed = (([DateTime]::UtcNow) - $start).TotalMilliseconds
    $windows = [RtFront]::AppWindows()
    # 1. A window that appeared since the launch: the app's (new window, or a new instance).
    foreach ($h in $windows) {
      if ($script:before.ContainsKey([long]$h) -or [RtFront]::IsIconic($h) -or (Test-Skip $h)) { continue }
      if (Set-Front $h) { return }
    }
    # 2. The app was already open (single-instance apps just show their window): its own window.
    #    Waits a little first, so a new window of an app that has several (Explorer) wins.
    if ($elapsed -gt 700) {
      foreach ($h in $windows) {
        if ((Test-Ours $h $hints $aumid $classes) -and (Set-Front $h)) { return }
      }
    }
    # 3. Something else than what was in front at launch time took the focus by itself: done.
    $fg = [RtFront]::GetForegroundWindow()
    if ($elapsed -gt 700 -and $fg -ne $snapFront -and $fg -ne [IntPtr]::Zero -and -not (Test-Skip $fg) -and $windows -contains $fg) { return }
    Start-Sleep -Milliseconds 120
  }
  throw "window not found"
}

while ($true) {
  $line = [Console]::In.ReadLine()
  if ($null -eq $line) { break }
  $id = $null
  try {
    $msg = $line | ConvertFrom-Json
    $id = $msg.id
    if ($msg.snap) {
      $script:before = @{}
      foreach ($h in [RtFront]::AppWindows()) { $script:before[[long]$h] = $true }
      $script:snapFront = [RtFront]::GetForegroundWindow()
    }
    elseif ($msg.raise -or $msg.focus) {
      $hints = @($msg.hints | Where-Object { $_ })
      $classes = @($msg.classes | Where-Object { $_ })
      if ($msg.focus) { Invoke-Focus $hints ([string]$msg.aumid) $classes }
      else { Invoke-Raise $hints ([string]$msg.aumid) $classes ([int]$msg.ms) }
    }
    $out = @{ id = $id; ok = $true }
  } catch {
    $out = @{ id = $id; ok = $false; error = $_.Exception.Message }
  }
  [Console]::Out.WriteLine(($out | ConvertTo-Json -Compress))
  [Console]::Out.Flush()
}
