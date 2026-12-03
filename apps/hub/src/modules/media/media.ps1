# Raidtech Edge Hub - media helper: what is playing on the PC (Windows media sessions, the panel
# shown by the volume keys) and the volume mixer (Core Audio). Long-lived, one JSON line per request.
#   hub -> helper : {"id":1,"cmd":"state"}
#                   {"id":2,"cmd":"control","session":"Spotify.exe","action":"next","value":null}
#                   {"id":3,"cmd":"audio"}
#                   {"id":4,"cmd":"set-volume","target":"master"|"<app key>","volume":0.5,"mute":true}
#                   {"id":5,"cmd":"color","file":"<sha1>.jpg"}  (average color of a downloaded artwork)
#   helper -> hub : {"id":1,"ok":true,"data":{...}} or {"id":1,"ok":false,"error":"..."}
# Artwork is written to the folder given as first argument (<sha1>.png|jpg), with its average color.
# ASCII only.
param([string]$ArtDir)

$ErrorActionPreference = 'Stop'
[Console]::InputEncoding = [System.Text.Encoding]::UTF8
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type -AssemblyName System.Runtime.WindowsRuntime
Add-Type -AssemblyName System.Drawing

Add-Type -ReferencedAssemblies System.Drawing -TypeDefinition @"
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;

public static class RtArt {
  // Average color of an image, leaning towards its saturated pixels (a usable accent), as #rrggbb.
  public static string Color(byte[] data) {
    try {
      using (var ms = new MemoryStream(data))
      using (var img = Image.FromStream(ms))
      using (var small = new Bitmap(img, new Size(24, 24))) {
        double r = 0, g = 0, b = 0, w = 0;
        for (int y = 0; y < 24; y++) for (int x = 0; x < 24; x++) {
          var c = small.GetPixel(x, y);
          int max = Math.Max(c.R, Math.Max(c.G, c.B)), min = Math.Min(c.R, Math.Min(c.G, c.B));
          double sat = max == 0 ? 0 : (max - min) / (double)max;
          double light = max / 255.0;
          double k = 0.05 + sat * sat * (light > 0.15 ? 1 : 0.2);
          r += c.R * k; g += c.G * k; b += c.B * k; w += k;
        }
        return String.Format("#{0:x2}{1:x2}{2:x2}", (int)(r / w), (int)(g / w), (int)(b / w));
      }
    } catch { return null; }
  }
}

public class RtAudioApp {
  public string key; public string name; public string path; public double volume; public bool mute; public bool active;
}

public static class RtAudio {
  [ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")] class MMDeviceEnumerator {}

  [ComImport, Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IMMDeviceEnumerator {
    [PreserveSig] int EnumAudioEndpoints(int flow, int mask, out IntPtr devices);
    [PreserveSig] int GetDefaultAudioEndpoint(int flow, int role, out IntPtr device);
  }

  // IMMDevice is called through its vtable: on some Windows builds the device object refuses
  // QueryInterface for IMMDevice itself (E_NOINTERFACE), so the CLR cannot wrap it.
  [UnmanagedFunctionPointer(CallingConvention.StdCall)] delegate int ActivateFn(IntPtr self, ref Guid iid, int ctx, IntPtr p, out IntPtr o);
  [UnmanagedFunctionPointer(CallingConvention.StdCall)] delegate int OpenStoreFn(IntPtr self, int access, out IntPtr store);
  static IntPtr Slot(IntPtr obj, int i) { return Marshal.ReadIntPtr(Marshal.ReadIntPtr(obj), i * IntPtr.Size); }

  class IMMDevice {
    IntPtr p;
    public IMMDevice(IntPtr p) { this.p = p; }
    ~IMMDevice() { if (p != IntPtr.Zero) Marshal.Release(p); }
    public object Activate(Guid iid) {
      var fn = (ActivateFn)Marshal.GetDelegateForFunctionPointer(Slot(p, 3), typeof(ActivateFn));
      IntPtr o;
      Marshal.ThrowExceptionForHR(fn(p, ref iid, 23 /* CLSCTX_ALL */, IntPtr.Zero, out o));
      try { return Marshal.GetObjectForIUnknown(o); } finally { Marshal.Release(o); }
    }
    public IPropertyStore Store() {
      var fn = (OpenStoreFn)Marshal.GetDelegateForFunctionPointer(Slot(p, 4), typeof(OpenStoreFn));
      IntPtr o;
      Marshal.ThrowExceptionForHR(fn(p, 0 /* read */, out o));
      try { return (IPropertyStore)Marshal.GetObjectForIUnknown(o); } finally { Marshal.Release(o); }
    }
  }

  [ComImport, Guid("886D8EEB-8CF2-4446-8D02-CDBA1DBDCF99"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IPropertyStore {
    [PreserveSig] int GetCount(out uint c);
    [PreserveSig] int GetAt(uint i, out PropKey k);
    [PreserveSig] int GetValue(ref PropKey k, out PropVariant v);
  }
  [StructLayout(LayoutKind.Sequential, Pack = 4)] struct PropKey { public Guid fmtid; public uint pid; }
  [StructLayout(LayoutKind.Explicit)] struct PropVariant { [FieldOffset(0)] public ushort vt; [FieldOffset(8)] public IntPtr p; [FieldOffset(8)] public long pad1; [FieldOffset(16)] public long pad2; }
  [DllImport("ole32.dll")] static extern int PropVariantClear(ref PropVariant v);

  [ComImport, Guid("5CDF2C82-841E-4546-9722-0CF74078229A"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IAudioEndpointVolume {
    int RegisterControlChangeNotify(IntPtr n);
    int UnregisterControlChangeNotify(IntPtr n);
    int GetChannelCount(out uint c);
    int SetMasterVolumeLevel(float db, ref Guid ctx);
    int SetMasterVolumeLevelScalar(float v, ref Guid ctx);
    int GetMasterVolumeLevel(out float db);
    int GetMasterVolumeLevelScalar(out float v);
    int SetChannelVolumeLevel(uint ch, float db, ref Guid ctx);
    int SetChannelVolumeLevelScalar(uint ch, float v, ref Guid ctx);
    int GetChannelVolumeLevel(uint ch, out float db);
    int GetChannelVolumeLevelScalar(uint ch, out float v);
    int SetMute([MarshalAs(UnmanagedType.Bool)] bool mute, ref Guid ctx);
    int GetMute([MarshalAs(UnmanagedType.Bool)] out bool mute);
  }

  [ComImport, Guid("77AA99A0-1BD6-484F-8BC7-2C654C9A9B6F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IAudioSessionManager2 {
    int GetAudioSessionControl(IntPtr guid, int flags, out IntPtr c);
    int GetSimpleAudioVolume(IntPtr guid, int flags, out IntPtr v);
    int GetSessionEnumerator(out IAudioSessionEnumerator e);
  }

  [ComImport, Guid("E2F5BB11-0570-40CA-ACDD-3AA01277DEE8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IAudioSessionEnumerator {
    int GetCount(out int n);
    int GetSession(int i, out IAudioSessionControl2 s);
  }

  [ComImport, Guid("bfb7ff88-7239-4fc9-8fa2-07c950be9c6d"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IAudioSessionControl2 {
    int GetState(out int state);
    int GetDisplayName([MarshalAs(UnmanagedType.LPWStr)] out string name);
    int SetDisplayName(string name, ref Guid ctx);
    int GetIconPath([MarshalAs(UnmanagedType.LPWStr)] out string path);
    int SetIconPath(string path, ref Guid ctx);
    int GetGroupingParam(out Guid g);
    int SetGroupingParam(ref Guid g, ref Guid ctx);
    int RegisterAudioSessionNotification(IntPtr n);
    int UnregisterAudioSessionNotification(IntPtr n);
    int GetSessionIdentifier([MarshalAs(UnmanagedType.LPWStr)] out string id);
    int GetSessionInstanceIdentifier([MarshalAs(UnmanagedType.LPWStr)] out string id);
    int GetProcessId(out uint pid);
    [PreserveSig] int IsSystemSoundsSession();
  }

  [ComImport, Guid("87CE5498-68D6-44E5-9215-6F7AE3DE2C78"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface ISimpleAudioVolume {
    int SetMasterVolume(float v, ref Guid ctx);
    int GetMasterVolume(out float v);
    int SetMute([MarshalAs(UnmanagedType.Bool)] bool mute, ref Guid ctx);
    int GetMute([MarshalAs(UnmanagedType.Bool)] out bool mute);
  }

  [ComImport, Guid("1C158861-B533-4B30-B1CF-E853E51C59B8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IChannelAudioVolume {
    int GetChannelCount(out uint n);
    int SetChannelVolume(uint i, float v, ref Guid ctx);
    int GetChannelVolume(uint i, out float v);
  }

  // Volume of one app session. ISimpleAudioVolume when the session offers it; some Windows builds
  // only offer IChannelAudioVolume: then mute is a volume of 0, the previous volume kept here.
  static Dictionary<string, float> muted = new Dictionary<string, float>();

  static void Read(Entry e, out float v, out bool m) {
    var simple = e.ctl as ISimpleAudioVolume;
    if (simple != null) { simple.GetMasterVolume(out v); simple.GetMute(out m); return; }
    var ch = (IChannelAudioVolume)e.ctl;
    uint n; ch.GetChannelCount(out n);
    v = 0;
    for (uint i = 0; i < n; i++) { float c; ch.GetChannelVolume(i, out c); v = Math.Max(v, c); }
    float before = 0;
    m = v == 0 && muted.TryGetValue(e.key, out before);
    if (m) v = before;
    else if (v > 0) muted.Remove(e.key);
  }

  static void Write(Entry e, double volume, int mute) {
    var simple = e.ctl as ISimpleAudioVolume;
    if (simple != null) {
      if (volume >= 0) simple.SetMasterVolume((float)Math.Min(1, volume), ref Ctx);
      if (mute >= 0) simple.SetMute(mute == 1, ref Ctx);
      return;
    }
    var ch = (IChannelAudioVolume)e.ctl;
    float cur; bool wasMuted;
    Read(e, out cur, out wasMuted);
    float target = volume >= 0 ? (float)Math.Min(1, volume) : cur;
    bool mutedNow = mute >= 0 ? mute == 1 : wasMuted;
    if (mutedNow) muted[e.key] = target; else muted.Remove(e.key);
    uint n; ch.GetChannelCount(out n);
    for (uint i = 0; i < n; i++) ch.SetChannelVolume(i, mutedNow ? 0 : target, ref Ctx);
  }

  [DllImport("kernel32.dll")] static extern IntPtr OpenProcess(uint access, bool inherit, uint pid);
  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern bool QueryFullProcessImageName(IntPtr h, int flags, StringBuilder name, ref int size);

  static Guid Ctx = new Guid("6f2b3f7e-3c1d-4f0a-9a3e-52a1d0e7b6c4");

  static IMMDevice Device() {
    var en = (IMMDeviceEnumerator)new MMDeviceEnumerator();
    IntPtr dev;
    Marshal.ThrowExceptionForHR(en.GetDefaultAudioEndpoint(0 /* render */, 1 /* multimedia */, out dev));
    return new IMMDevice(dev);
  }

  static IAudioEndpointVolume Endpoint(IMMDevice dev) {
    return (IAudioEndpointVolume)dev.Activate(typeof(IAudioEndpointVolume).GUID);
  }

  public static string DeviceName() {
    try {
      IPropertyStore ps = Device().Store();
      var key = new PropKey { fmtid = new Guid("a45c254e-df1c-4efd-8020-67d146a850e0"), pid = 14 };
      PropVariant v;
      if (ps.GetValue(ref key, out v) != 0) return null;
      string s = (v.vt == 31 && v.p != IntPtr.Zero) ? Marshal.PtrToStringUni(v.p) : null;
      PropVariantClear(ref v);
      return s;
    } catch { return null; }
  }

  public static double MasterVolume() { float v; Endpoint(Device()).GetMasterVolumeLevelScalar(out v); return v; }
  public static bool MasterMute() { bool m; Endpoint(Device()).GetMute(out m); return m; }
  public static void SetMasterVolume(double v) { Endpoint(Device()).SetMasterVolumeLevelScalar((float)Math.Max(0, Math.Min(1, v)), ref Ctx); }
  public static void SetMasterMute(bool m) { Endpoint(Device()).SetMute(m, ref Ctx); }

  static string ProcessPath(uint pid) {
    IntPtr h = OpenProcess(0x1000, false, pid);
    if (h == IntPtr.Zero) return null;
    try {
      int size = 1024;
      var sb = new StringBuilder(size);
      return QueryFullProcessImageName(h, 0, sb, ref size) ? sb.ToString() : null;
    } finally { CloseHandle(h); }
  }

  class Entry { public IAudioSessionControl2 ctl; public string key; public uint pid; public bool active; }

  static List<Entry> Entries() {
    var list = new List<Entry>();
    var mgr = (IAudioSessionManager2)Device().Activate(typeof(IAudioSessionManager2).GUID);
    IAudioSessionEnumerator en;
    Marshal.ThrowExceptionForHR(mgr.GetSessionEnumerator(out en));
    int n;
    en.GetCount(out n);
    for (int i = 0; i < n; i++) {
      IAudioSessionControl2 s;
      if (en.GetSession(i, out s) != 0 || s == null) continue;
      int state;
      s.GetState(out state);
      if (state == 2 /* expired */) continue;
      uint pid;
      s.GetProcessId(out pid);
      string key;
      if (s.IsSystemSoundsSession() == 0) key = "system";
      else {
        try { key = Process.GetProcessById((int)pid).ProcessName.ToLowerInvariant(); } catch { continue; }
      }
      list.Add(new Entry { ctl = s, key = key, pid = pid, active = state == 1 });
    }
    return list;
  }

  // Apps with an audio session on the default output, one per process name (Chrome has many).
  public static List<RtAudioApp> Apps() {
    var byKey = new Dictionary<string, RtAudioApp>();
    var order = new List<RtAudioApp>();
    foreach (var e in Entries()) {
      float v; bool m;
      Read(e, out v, out m);
      RtAudioApp app;
      if (!byKey.TryGetValue(e.key, out app)) {
        app = new RtAudioApp { key = e.key, volume = v, mute = m, active = e.active };
        if (e.key != "system") {
          app.path = ProcessPath(e.pid);
          app.name = e.key;
          try {
            if (app.path != null) {
              var info = FileVersionInfo.GetVersionInfo(app.path);
              if (!String.IsNullOrWhiteSpace(info.FileDescription)) app.name = info.FileDescription.Trim();
              else if (!String.IsNullOrWhiteSpace(info.ProductName)) app.name = info.ProductName.Trim();
            }
          } catch { }
        }
        byKey[e.key] = app;
        order.Add(app);
      } else {
        // The loudest session of the app speaks for it; any active one makes it active.
        if (e.active && !app.active) { app.volume = v; app.mute = m; }
        app.active = app.active || e.active;
      }
    }
    return order;
  }

  public static int SetApp(string key, double volume, int mute) {
    int n = 0;
    foreach (var e in Entries()) {
      if (e.key != key) continue;
      Write(e, volume, mute);
      n++;
    }
    return n;
  }
}
"@

# --- WinRT (Windows media sessions) -------------------------------------------------------------
$asTask = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
  $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
})[0]
function Wait-Op($op, [Type]$type) {
  $task = $asTask.MakeGenericMethod($type).Invoke($null, @($op))
  [void]$task.Wait(5000)
  if (-not $task.IsCompleted) { throw "Windows did not answer" }
  return $task.Result
}
[void][Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType = WindowsRuntime]
[void][Windows.Storage.Streams.IRandomAccessStreamWithContentType, Windows.Storage.Streams, ContentType = WindowsRuntime]
[void][Windows.Media.MediaPlaybackAutoRepeatMode, Windows.Media, ContentType = WindowsRuntime]
$TManager = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]
$TProps = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties]
$TStream = [Windows.Storage.Streams.IRandomAccessStreamWithContentType]
$asStream = [System.IO.WindowsRuntimeStreamExtensions].GetMethod("AsStreamForRead", [type[]]@([Windows.Storage.Streams.IInputStream]))
$script:manager = $null

function Get-Manager {
  if (-not $script:manager) { $script:manager = Wait-Op ($TManager::RequestAsync()) $TManager }
  return $script:manager
}

# --- app names and icons ------------------------------------------------------------------------
$script:apps = @{}
$script:startApps = $null
$script:startAppsAt = [DateTime]::MinValue

function Find-StartApp([string]$aumid) {
  if (-not $script:startApps -or (([DateTime]::UtcNow - $script:startAppsAt).TotalSeconds -gt 60)) {
    try { $script:startApps = @(Get-StartApps) } catch { $script:startApps = @() }
    $script:startAppsAt = [DateTime]::UtcNow
  }
  $exact = $script:startApps | Where-Object { $_.AppID -eq $aumid } | Select-Object -First 1
  if ($exact) { return $exact }
  if ($aumid -match '\.exe$') {
    return $script:startApps | Where-Object { $_.AppID -like ("*\" + $aumid) } | Select-Object -First 1
  }
  return $null
}

# Display name, icon source (for the hub's icon extractor) and process name of a media session's app.
function Resolve-App([string]$aumid) {
  if ($script:apps.ContainsKey($aumid)) { return $script:apps[$aumid] }
  $app = @{ name = $aumid; icon = $null; proc = $null }
  $start = Find-StartApp $aumid
  if ($start) {
    $app.name = $start.Name
    $app.icon = "shell:AppsFolder\" + $start.AppID
  }
  $procName = ($aumid -replace '\.exe$', '')
  if ($procName -notmatch '[\\!]') {
    $p = Get-Process -Name $procName -ErrorAction SilentlyContinue | Where-Object { $_.Path } | Select-Object -First 1
    if ($p) {
      $app.proc = $p.ProcessName.ToLowerInvariant()
      if (-not $start) {
        $app.icon = $p.Path
        $desc = $p.MainModule.FileVersionInfo.FileDescription
        $app.name = if ($desc) { $desc.Trim() } else { $p.ProcessName }
      }
    }
  }
  if (-not $start -and $app.name -eq $aumid) {
    # Store app ids: "Publisher.App_hash!App" -> "App"
    $app.name = (($aumid -split '!')[-1] -replace '\.exe$', '')
  }
  if ($start -or $app.proc) { $script:apps[$aumid] = $app }
  return $app
}

# --- artwork ------------------------------------------------------------------------------------
$script:art = @{}   # aumid -> @{ key; tries; file; color }

function Read-Art($thumb) {
  $stream = Wait-Op ($thumb.OpenReadAsync()) $TStream
  $net = $asStream.Invoke($null, @($stream))
  $ms = New-Object System.IO.MemoryStream
  $net.CopyTo($ms)
  $net.Dispose()
  return ,$ms.ToArray()
}

function Save-Art([byte[]]$bytes) {
  if (-not $bytes -or $bytes.Length -lt 8) { return $null }
  $sha = [System.Security.Cryptography.SHA1]::Create()
  $hash = -join ($sha.ComputeHash($bytes) | ForEach-Object { $_.ToString("x2") })
  $ext = if ($bytes[0] -eq 0x89 -and $bytes[1] -eq 0x50) { "png" } else { "jpg" }
  $file = "$hash.$ext"
  $path = Join-Path $ArtDir $file
  if (-not (Test-Path -LiteralPath $path)) { [System.IO.File]::WriteAllBytes($path, $bytes) }
  return @{ file = $file; color = [RtArt]::Color($bytes) }
}

# The art of a track: read when the track changes, and again a few times after (apps often set the
# title first and the picture a moment later).
function Get-Art([string]$aumid, [string]$key, $thumb) {
  $a = $script:art[$aumid]
  if (-not $a -or $a.key -ne $key) {
    $a = @{ key = $key; tries = 0; file = $null; color = $null }
    $script:art[$aumid] = $a
  }
  if ($a.tries -lt 4 -and $thumb -and $ArtDir) {
    $a.tries++
    try {
      $saved = Save-Art (Read-Art $thumb)
      if ($saved) { $a.file = $saved.file; $a.color = $saved.color }
    } catch { }
  }
  return $a
}

# --- state --------------------------------------------------------------------------------------
function Get-Ms($span) { if ($null -eq $span) { return 0 } return [long]$span.TotalMilliseconds }

function Get-State {
  $mgr = Get-Manager
  $current = $mgr.GetCurrentSession()
  $sessions = New-Object System.Collections.ArrayList
  $seen = @{}
  foreach ($s in $mgr.GetSessions()) {
    $id = $s.SourceAppUserModelId
    if (-not $id -or $seen.ContainsKey($id)) { continue }
    $seen[$id] = $true
    $props = $null
    try { $props = Wait-Op ($s.TryGetMediaPropertiesAsync()) $TProps } catch { }
    $pb = $s.GetPlaybackInfo()
    $tl = $s.GetTimelineProperties()
    $c = $pb.Controls
    $app = Resolve-App $id
    $title = if ($props) { [string]$props.Title } else { "" }
    $artist = if ($props) { [string]$props.Artist } else { "" }
    if (-not $artist -and $props) { $artist = [string]$props.AlbumArtist }
    $album = if ($props) { [string]$props.AlbumTitle } else { "" }
    $art = Get-Art $id ("$title|$artist|$album") ($(if ($props) { $props.Thumbnail } else { $null }))
    $repeat = $null
    if ($null -ne $pb.AutoRepeatMode) { $repeat = $pb.AutoRepeatMode.ToString().ToLowerInvariant() }
    $updated = 0
    try { $updated = $tl.LastUpdatedTime.ToUnixTimeMilliseconds() } catch { }
    [void]$sessions.Add(@{
      id = $id
      app = $app.name
      iconSrc = $app.icon
      proc = $app.proc
      title = $title
      artist = $artist
      album = $album
      art = $art.file
      color = $art.color
      status = $pb.PlaybackStatus.ToString().ToLowerInvariant()
      start = Get-Ms $tl.StartTime
      end = Get-Ms $tl.EndTime
      position = Get-Ms $tl.Position
      updated = $updated
      shuffle = $pb.IsShuffleActive
      repeat = $repeat
      can = @{
        play = $c.IsPlayEnabled; pause = $c.IsPauseEnabled; toggle = $c.IsPlayPauseToggleEnabled
        next = $c.IsNextEnabled; previous = $c.IsPreviousEnabled; seek = $c.IsPlaybackPositionEnabled
        shuffle = $c.IsShuffleEnabled; repeat = $c.IsRepeatEnabled
      }
    })
  }
  return @{
    now = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
    current = $(if ($current) { $current.SourceAppUserModelId } else { $null })
    sessions = $sessions
  }
}

function Invoke-Control([string]$session, [string]$action, $value) {
  $s = (Get-Manager).GetSessions() | Where-Object { $_.SourceAppUserModelId -eq $session } | Select-Object -First 1
  if (-not $s) { throw "session not found" }
  $op = switch ($action) {
    "toggle" { $s.TryTogglePlayPauseAsync() }
    "play" { $s.TryPlayAsync() }
    "pause" { $s.TryPauseAsync() }
    "next" { $s.TrySkipNextAsync() }
    "previous" { $s.TrySkipPreviousAsync() }
    "seek" { $s.TryChangePlaybackPositionAsync([long]([double]$value * 10000)) }
    "shuffle" { $s.TryChangeShuffleActiveAsync([bool]$value) }
    "repeat" {
      $mode = switch ([string]$value) { "track" { 1 } "list" { 2 } default { 0 } }
      $s.TryChangeAutoRepeatModeAsync([Windows.Media.MediaPlaybackAutoRepeatMode]$mode)
    }
    default { throw "unknown action $action" }
  }
  if (-not (Wait-Op $op ([bool]))) { throw "refused by the app" }
}

# --- audio --------------------------------------------------------------------------------------
function Get-Audio {
  $apps = New-Object System.Collections.ArrayList
  foreach ($a in [RtAudio]::Apps()) {
    [void]$apps.Add(@{ key = $a.key; name = $a.name; path = $a.path; volume = $a.volume; mute = $a.mute; active = $a.active })
  }
  return @{
    device = [RtAudio]::DeviceName()
    volume = [RtAudio]::MasterVolume()
    mute = [RtAudio]::MasterMute()
    apps = $apps
  }
}

function Set-Volume([string]$target, $volume, $mute) {
  if ($target -eq "master") {
    if ($null -ne $volume) { [RtAudio]::SetMasterVolume([double]$volume) }
    if ($null -ne $mute) { [RtAudio]::SetMasterMute([bool]$mute) }
    return
  }
  $v = if ($null -ne $volume) { [double]$volume } else { -1 }
  $m = if ($null -ne $mute) { [int][bool]$mute } else { -1 }
  if ([RtAudio]::SetApp($target, $v, $m) -eq 0) { throw "app not found" }
}

if ($ArtDir) { [void](New-Item -ItemType Directory -Force -Path $ArtDir) }

while ($true) {
  $line = [Console]::In.ReadLine()
  if ($null -eq $line) { break }
  $id = $null
  try {
    $msg = $line | ConvertFrom-Json
    $id = $msg.id
    $data = switch ($msg.cmd) {
      "state" { Get-State }
      "control" { Invoke-Control ([string]$msg.session) ([string]$msg.action) $msg.value; $null }
      "audio" { Get-Audio }
      "set-volume" { Set-Volume ([string]$msg.target) $msg.volume $msg.mute; $null }
      "color" {
        # Accent color of an artwork the hub downloaded (a file name in the art folder only).
        $name = [string]$msg.file
        if ($name -notmatch '^[a-f0-9]{40}\.(png|jpg)$') { throw "bad file" }
        [RtArt]::Color([System.IO.File]::ReadAllBytes((Join-Path $ArtDir $name)))
      }
      default { throw "unknown command" }
    }
    $out = @{ id = $id; ok = $true; data = $data }
  } catch {
    $out = @{ id = $id; ok = $false; error = $_.Exception.Message }
  }
  [Console]::Out.WriteLine(($out | ConvertTo-Json -Compress -Depth 6))
  [Console]::Out.Flush()
}
