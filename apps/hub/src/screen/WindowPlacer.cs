// Raidtech Edge Hub - puts another program's window full screen on the XENEON EDGE, and back exactly where it was.
// Compiled with EdgeScreen.cs by screen.ps1 (C# 5, .NET Framework).
//
// - One window at a time. Its frame goes (title bar, borders), it covers the whole monitor, never topmost: the hub's
//   window and the aside strip stay above it. What a program refuses (a maximum size) is reported, not forced.
// - What it was before (place, size, styles, maximized, topmost) is written to a file before anything changes, so the
//   next start gives the window back even if this process was killed.
// - Watches the window: closed, minimized, hidden, dragged away, monitor unplugged. The hub is told each time.
// - Drag and drop: while a window is dragged near the monitor, a drop zone shows there; dropped on it, it fills it.
// - Everything runs on its own thread, per-monitor DPI aware (all coordinates are physical pixels): a program that
//   answers slowly never freezes the hub's window or the strip.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Globalization;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Windows.Forms;

public class WindowPlacer {
  [StructLayout(LayoutKind.Sequential)] public struct POINT { public int X, Y; }
  [StructLayout(LayoutKind.Sequential)] struct RECT {
    public int Left, Top, Right, Bottom;
    public int W { get { return Right - Left; } }
    public int H { get { return Bottom - Top; } }
    public bool Same(RECT o) { return Left == o.Left && Top == o.Top && Right == o.Right && Bottom == o.Bottom; }
    public bool Has(int x, int y) { return x >= Left && x < Right && y >= Top && y < Bottom; }
    public static RECT At(int x, int y, int w, int h) { return new RECT { Left = x, Top = y, Right = x + w, Bottom = y + h }; }
  }
  [StructLayout(LayoutKind.Sequential)] struct WINDOWPLACEMENT { public int length, flags, showCmd; public POINT min, max; public RECT normal; }
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] struct MONITORINFOEX {
    public int cbSize; public RECT rcMonitor, rcWork; public int dwFlags;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string szDevice;
  }
  [StructLayout(LayoutKind.Sequential)] struct GUITHREADINFO {
    public int cbSize, flags; public IntPtr active, focus, capture, menuOwner, moveSize, caret; public RECT rcCaret;
  }
  delegate bool EnumProc(IntPtr h, IntPtr l);
  delegate bool MonitorProc(IntPtr mon, IntPtr dc, IntPtr rect, IntPtr l);
  delegate void WinEventProc(IntPtr hook, uint ev, IntPtr h, int obj, int child, uint thread, uint time);

  [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc cb, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumChildWindows(IntPtr h, EnumProc cb, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumDisplayMonitors(IntPtr dc, IntPtr clip, MonitorProc cb, IntPtr l);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern bool GetMonitorInfo(IntPtr mon, ref MONITORINFOEX info);
  [DllImport("user32.dll")] static extern IntPtr MonitorFromRect(ref RECT r, int flags);
  [DllImport("user32.dll")] static extern IntPtr MonitorFromWindow(IntPtr h, int flags);
  [DllImport("user32.dll")] static extern bool IsWindow(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsZoomed(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsHungAppWindow(IntPtr h);
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern IntPtr GetWindow(IntPtr h, uint cmd);
  [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr h, uint kind);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int max);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int max);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] static extern bool GetGUIThreadInfo(uint thread, ref GUITHREADINFO info);
  [DllImport("user32.dll")] static extern int GetWindowLong(IntPtr h, int i);
  [DllImport("user32.dll", SetLastError = true)] static extern int SetWindowLong(IntPtr h, int i, int v);
  [DllImport("user32.dll", SetLastError = true)] static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int w, int hh, uint flags);
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] static extern bool GetClientRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] static extern bool ClientToScreen(IntPtr h, ref POINT p);
  [DllImport("user32.dll")] static extern bool GetWindowPlacement(IntPtr h, ref WINDOWPLACEMENT p);
  [DllImport("user32.dll", SetLastError = true)] static extern bool SetWindowPlacement(IntPtr h, ref WINDOWPLACEMENT p);
  [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h, int cmd);
  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] static extern void keybd_event(byte vk, byte scan, int flags, UIntPtr extra);
  [DllImport("user32.dll")] static extern int GetDpiForWindow(IntPtr h);
  [DllImport("user32.dll")] static extern bool GetCursorPos(out POINT p);
  [DllImport("user32.dll")] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr c);
  [DllImport("user32.dll")] static extern IntPtr SendMessageTimeout(IntPtr h, uint msg, IntPtr w, IntPtr l, uint flags, uint ms, out IntPtr result);
  [DllImport("user32.dll")] static extern IntPtr SetWinEventHook(uint min, uint max, IntPtr mod, WinEventProc cb, uint pid, uint thread, uint flags);
  [DllImport("user32.dll")] static extern bool UnhookWinEvent(IntPtr hook);
  [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h, int attr, out int v, int size);
  [DllImport("kernel32.dll")] static extern IntPtr OpenProcess(uint access, bool inherit, uint pid);
  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
  [DllImport("kernel32.dll")] static extern bool GetProcessTimes(IntPtr p, out long born, out long died, out long kernel, out long user);
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern bool QueryFullProcessImageName(IntPtr p, int flags, StringBuilder s, ref int len);
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern int GetApplicationUserModelId(IntPtr p, ref uint len, StringBuilder id);
  [DllImport("advapi32.dll", SetLastError = true)] static extern bool OpenProcessToken(IntPtr p, uint access, out IntPtr token);
  [DllImport("advapi32.dll")] static extern bool GetTokenInformation(IntPtr token, int kind, IntPtr buf, int size, out int needed);
  [DllImport("advapi32.dll")] static extern IntPtr GetSidSubAuthority(IntPtr sid, uint n);
  [DllImport("advapi32.dll")] static extern IntPtr GetSidSubAuthorityCount(IntPtr sid);

  const int GWL_STYLE = -16, GWL_EXSTYLE = -20;
  /// The frame: title bar, border, sizing border.
  const int FRAME = 0xC00000 | 0x40000;
  /// Its raised or sunken edges (dialog frame, window edge, client edge, static edge).
  const int EX_FRAME = 0x1 | 0x100 | 0x200 | 0x20000;
  const int WS_EX_TOPMOST = 0x8, WS_EX_TOOLWINDOW = 0x80, WS_EX_APPWINDOW = 0x40000;
  const uint NOSIZE = 0x1, NOMOVE = 0x2, NOZORDER = 0x4, NOACTIVATE = 0x10, FRAMECHANGED = 0x20;
  const int SW_NORMAL = 1, SW_MINIMIZED = 2, SW_MAXIMIZED = 3, SW_SHOWNOACTIVATE = 4, SW_SHOWMINNOACTIVE = 7;
  static readonly IntPtr TOP = IntPtr.Zero, BOTTOM = (IntPtr)1, TOPMOST = (IntPtr)(-1), NOTOPMOST = (IntPtr)(-2);
  const int WATCH_MS = 250, DRAG_MS = 30;
  /// How close to the monitor the cursor brings a dragged window before the drop zone shows, in pixels.
  const int NEAR = 200;

  /// What a window was before we touched it.
  class Saved {
    public IntPtr H;
    public uint Pid;
    public long Born;
    /// Style bits taken away, put back as they were.
    public int Style, Ex;
    public bool Topmost;
    public WINDOWPLACEMENT Place;
    public RECT Rect;
  }
  class Drag { public IntPtr H; public Saved Was; public bool Sizing, Near, Hot; public POINT Start; }

  /// One line for the hub ("win {json}"); called on the worker thread.
  public Action<string> Send = delegate { };
  /// Shows, lights up or hides the drop zone (visible, cursor over it).
  public Action<bool, bool> Zone = delegate { };
  /// A window is being dragged: the mouse may go onto the XENEON EDGE.
  public Action<bool> Dragging = delegate { };
  /// Where the mouse is (tools/window-test plays a drag without touching the real one).
  public Func<POINT> Cursor = () => { POINT p; GetCursorPos(out p); return p; };

  readonly string journal;
  readonly ManualResetEvent started = new ManualResetEvent(false);
  Control ui;
  // Used on the worker thread only.
  System.Windows.Forms.Timer watch, dragTimer;
  string device;
  RECT edge;
  bool hasEdge, covered = true, wasFront;
  int offCount, cloakCount;
  Saved placed;
  Drag drag;
  IntPtr hook;
  WinEventProc hookProc;
  static readonly Dictionary<string, string[]> apps = new Dictionary<string, string[]>();

  public WindowPlacer(string journal) { this.journal = journal; }

  // ---------- from the other threads ----------

  public void Start() {
    var t = new Thread(Run);
    t.IsBackground = true;
    t.SetApartmentState(ApartmentState.STA); // icons come from the shell
    t.Start();
    started.WaitOne(5000);
  }

  void Post(Action a) {
    if (ui == null) return;
    try { ui.BeginInvoke((Action)(() => { try { a(); } catch (Exception e) { Send("log window placement: " + e.Message); } })); }
    catch (InvalidOperationException) { } // stopping
  }

  /// The XENEON EDGE's device name (null: unplugged, or the hub's window is off), and whether the hub's window covers it.
  public void SetEdge(string name, bool cover) { Post(() => OnEdge(name, cover)); }

  /// A command of the hub: "list", "place" (window), "back", "drop" (text: the zone's words, empty turns it off).
  public void Command(int id, string op, string window, string text) { Post(() => OnCommand(id, op, window, text)); }

  /// The hub stops: the window goes back first. Waits a moment for it, no more (the file is there for the next start).
  public void Stop() {
    if (ui == null) return;
    try {
      var done = ui.BeginInvoke((Action)(() => { SetDrop(false); if (placed != null) GiveBack(); }));
      done.AsyncWaitHandle.WaitOne(1300);
    } catch (InvalidOperationException) { }
  }

  /// Gives back the window a killed hub left on the XENEON EDGE, if it is still there (also used by the uninstaller).
  public static bool Recover(string journal) {
    SetThreadDpiAwarenessContext((IntPtr)(-4));
    var s = Read(journal);
    if (s == null) return false;
    var p = new WindowPlacer(journal);
    p.placed = s;
    bool done = p.IsSame(s) && p.Restore(s);
    if (done || !p.IsSame(s)) p.Forget();
    return done;
  }

  void Run() {
    try { SetThreadDpiAwarenessContext((IntPtr)(-4)); } catch (EntryPointNotFoundException) { } // per monitor v2
    try { if (Recover(journal)) Send("log a window left on the XENEON EDGE is back where it was"); }
    catch (Exception e) { Send("log window placement: " + e.Message); }
    ui = new Control();
    var h = ui.Handle; // creates it on this thread
    watch = new System.Windows.Forms.Timer { Interval = WATCH_MS };
    watch.Tick += (s, e) => Watch();
    dragTimer = new System.Windows.Forms.Timer { Interval = DRAG_MS };
    dragTimer.Tick += (s, e) => OnDrag();
    started.Set();
    Application.Run(new ApplicationContext());
    if (hook != IntPtr.Zero) UnhookWinEvent(hook);
    GC.KeepAlive(h);
  }

  // ---------- commands ----------

  void OnCommand(int id, string op, string window, string text) {
    string error = null, data = "null";
    try {
      switch (op) {
        case "list": data = ListJson(); break;
        case "place":
          long n;
          if (!long.TryParse(window, NumberStyles.Integer, CultureInfo.InvariantCulture, out n)) { error = "gone"; break; }
          error = PlaceWindow((IntPtr)n, null, out data);
          break;
        case "back": if (placed != null && !GiveBack()) error = "hung"; break;
        case "drop": SetDrop(text.Length > 0); break;
        default: error = "unknown"; break;
      }
    } catch (Exception e) {
      Send("log window placement (" + op + "): " + e.Message);
      error = "failed";
    }
    Send("win {\"id\":" + id + (error == null ? ",\"data\":" + (data ?? "null") : ",\"error\":" + Json(error)) + "}");
  }

  void Event(string name, string more) { Send("win {\"event\":" + Json(name) + more + "}"); }

  void OnEdge(string name, bool cover) {
    device = name;
    var before = edge;
    hasEdge = FindEdge();
    if (cover != covered) { covered = cover; OnCovered(); }
    if (placed == null) return;
    if (!hasEdge) {
      GiveBack();
      Event("gone", ",\"reason\":\"screen\"");
    } else if (!edge.Same(before)) Fit(placed.H); // turned upright, moved in Windows' settings
  }

  /// The hub's window came over the placed one (a swipe), or left it.
  void OnCovered() {
    if (placed == null) return;
    // Under everything while covered: Windows then never picks it when another program closes.
    if (covered) SetWindowPos(placed.H, BOTTOM, 0, 0, 0, 0, NOMOVE | NOSIZE | NOACTIVATE);
    else Raise(placed.H);
    wasFront = GetForegroundWindow() == placed.H;
  }

  bool FindEdge() {
    if (device == null) return false;
    bool found = false;
    var info = new MONITORINFOEX();
    EnumDisplayMonitors(IntPtr.Zero, IntPtr.Zero, (mon, dc, r, l) => {
      info.cbSize = Marshal.SizeOf(info);
      if (GetMonitorInfo(mon, ref info) && info.szDevice == device) { edge = info.rcMonitor; found = true; }
      return !found;
    }, IntPtr.Zero);
    return found;
  }

  // ---------- placing ----------

  /// Puts `h` full screen on the XENEON EDGE. Returns an error code, or null with what was done in `data`.
  /// `was`: what it was before a drag brought it here (else read now).
  string PlaceWindow(IntPtr h, Saved was, out string data) {
    data = null;
    if (!hasEdge) return "screen";
    if (placed != null && placed.H == h && IsSame(placed)) { Raise(h); data = PlacedJson(h); return null; }
    if (!IsWindow(h) || !IsAppWindow(h)) return "gone";
    if (IsElevated(h)) return "elevated";
    if (IsHungAppWindow(h)) return "hung";
    bool had = placed != null;
    if (had && !GiveBack()) return "hung";
    string error = Take(h, was);
    if (error == null) data = PlacedJson(h);
    else if (had) Event("gone", ",\"reason\":\"back\""); // the one before it went back all the same
    return error;
  }

  /// A program opened a moment ago may still take the focus as its window leaves its minimized state: back to the game
  /// or app that had it. Windows refuses that to a program in the background, until a key: Alt, which only the window
  /// being placed gets (as in EdgeScreen.cs for text fields).
  static void GiveFocus(IntPtr to) {
    if (SetForegroundWindow(to)) return;
    keybd_event(0x12, 0, 0, UIntPtr.Zero);
    keybd_event(0x12, 0, 0x2, UIntPtr.Zero);
    SetForegroundWindow(to);
  }

  /// Set by the helper: screen.ps1, started once to give the window back if this process is killed.
  public string GuardScript;
  System.Diagnostics.Process guard;

  void Guard() {
    if (GuardScript == null || (guard != null && !guard.HasExited)) return;
    try {
      // Through the shell: it must not inherit the pipes to the hub.
      guard = System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo("powershell.exe",
        "-NoProfile -NonInteractive -ExecutionPolicy Bypass -STA -WindowStyle Hidden -File \"" + GuardScript + "\" -Recover -Journal \"" + journal
        + "\" -After " + System.Diagnostics.Process.GetCurrentProcess().Id) { UseShellExecute = true, WindowStyle = System.Diagnostics.ProcessWindowStyle.Hidden });
    } catch (Exception e) { Send("log no guard for the window: " + e.Message); }
  }

  string Take(IntPtr h, Saved was) {
    Guard();
    var s = was ?? Capture(h);
    int style = GetWindowLong(h, GWL_STYLE), ex = GetWindowLong(h, GWL_EXSTYLE);
    s.Style = style & FRAME;
    s.Ex = ex & EX_FRAME;
    Write(s);
    placed = s;
    // Out of maximized or minimized first, already on the XENEON EDGE, without taking the focus.
    if (IsIconic(h) || IsZoomed(h)) {
      var p = PlacementOf(h);
      p.showCmd = SW_SHOWNOACTIVATE;
      p.flags = 0;
      p.normal = edge;
      var front = GetForegroundWindow();
      SetWindowPlacement(h, ref p);
      if (front != IntPtr.Zero && front != h && GetForegroundWindow() == h) GiveFocus(front);
    }
    if (s.Topmost) SetWindowPos(h, NOTOPMOST, 0, 0, 0, 0, NOMOVE | NOSIZE | NOACTIVATE);
    if (s.Style != 0) SetWindowLong(h, GWL_STYLE, GetWindowLong(h, GWL_STYLE) & ~FRAME);
    if (s.Ex != 0) SetWindowLong(h, GWL_EXSTYLE, GetWindowLong(h, GWL_EXSTYLE) & ~EX_FRAME);
    if (!SetWindowPos(h, TOP, edge.Left, edge.Top, edge.W, edge.H, NOACTIVATE | NOZORDER | FRAMECHANGED)) {
      int code = Marshal.GetLastWin32Error();
      GiveBack();
      return code == 5 ? "elevated" : "refused";
    }
    Fit(h);
    if (!IsWindow(h)) { Forget(); return "gone"; }
    if (!OnEdgeNow(h)) { GiveBack(); return "refused"; }
    if (covered) SetWindowPos(h, BOTTOM, 0, 0, 0, 0, NOMOVE | NOSIZE | NOACTIVATE); else Raise(h);
    wasFront = GetForegroundWindow() == h;
    offCount = cloakCount = 0;
    watch.Start();
    Send("log window on the XENEON EDGE: " + AppOf(h)[1] + " " + RectOf(h).W + "x" + RectOf(h).H + (Fills(h) ? "" : " (does not fill it)"));
    return null;
  }

  /// Covers the monitor, asking again until the window settles: a program may answer late, resize itself when the DPI
  /// changes, or (a console) take the size and the place only one at a time.
  void Fit(IntPtr h) {
    var want = edge;
    int stable = 0;
    for (int i = 0; i < 8 && stable < 2 && IsWindow(h); i++) {
      var now = RectOf(h);
      if (now.Same(want)) stable++;
      else {
        stable = 0;
        SetWindowPos(h, TOP, want.Left, want.Top, want.W, want.H, NOACTIVATE | NOZORDER);
        now = RectOf(h);
        if (now.Left != want.Left || now.Top != want.Top) SetWindowPos(h, TOP, want.Left, want.Top, 0, 0, NOSIZE | NOACTIVATE | NOZORDER);
      }
      Thread.Sleep(i < 2 ? 60 : 100);
      want = WithMargins(h);
    }
    // It keeps a size of its own: in the middle of what it does not fill.
    var r = RectOf(h);
    if (r.W < edge.W - 2 || r.H < edge.H - 2)
      SetWindowPos(h, TOP, edge.Left + Math.Max(0, (edge.W - r.W) / 2), edge.Top + Math.Max(0, (edge.H - r.H) / 2), 0, 0, NOSIZE | NOACTIVATE | NOZORDER);
  }

  /// The monitor, plus the few pixels browsers keep around their page for a sizing border they no longer have, on the
  /// sides where no other monitor would show them.
  RECT WithMargins(IntPtr h) {
    var w = edge;
    var now = RectOf(h);
    var c = ClientOf(h);
    int max = 10 * Math.Max(96, GetDpiForWindow(h)) / 96;
    int left = c.Left - now.Left, right = now.Right - c.Right, bottom = now.Bottom - c.Bottom;
    if (left > 0 && left <= max && Free(RECT.At(edge.Left - max, edge.Top, max, edge.H))) w.Left -= left;
    if (right > 0 && right <= max && Free(RECT.At(edge.Right, edge.Top, max, edge.H))) w.Right += right;
    if (bottom > 0 && bottom <= max && Free(RECT.At(edge.Left, edge.Bottom, edge.W, max))) w.Bottom += bottom;
    return w;
  }

  static bool Free(RECT r) { return MonitorFromRect(ref r, 0) == IntPtr.Zero; }

  /// Above the other windows without the focus: as topmost for an instant (Windows ignores a plain "top" from here).
  static void Raise(IntPtr h) {
    SetWindowPos(h, TOPMOST, 0, 0, 0, 0, NOMOVE | NOSIZE | NOACTIVATE);
    SetWindowPos(h, NOTOPMOST, 0, 0, 0, 0, NOMOVE | NOSIZE | NOACTIVATE);
  }

  bool OnEdgeNow(IntPtr h) {
    var r = RectOf(h);
    return edge.Has(r.Left + r.W / 2, r.Top + r.H / 2);
  }

  bool Fills(IntPtr h) {
    var r = RectOf(h);
    return r.Left <= edge.Left + 2 && r.Top <= edge.Top + 2 && r.Right >= edge.Right - 2 && r.Bottom >= edge.Bottom - 2;
  }

  // ---------- giving back ----------

  /// The placed window goes back where it was. False (and still ours) when it does not answer right now.
  bool GiveBack() {
    var s = placed;
    if (s == null) return true;
    if (IsSame(s)) {
      if (IsHungAppWindow(s.H)) return false;
      Restore(s);
    }
    Forget();
    return true;
  }

  void Forget() {
    placed = null;
    if (watch != null) watch.Stop();
    try { File.Delete(journal); } catch (IOException) { } catch (UnauthorizedAccessException) { }
  }

  /// The frame back, nothing else.
  static void Reframe(Saved s) {
    if (s.Style != 0) SetWindowLong(s.H, GWL_STYLE, GetWindowLong(s.H, GWL_STYLE) | s.Style);
    if (s.Ex != 0) SetWindowLong(s.H, GWL_EXSTYLE, GetWindowLong(s.H, GWL_EXSTYLE) | s.Ex);
    if (s.Topmost) SetWindowPos(s.H, TOPMOST, 0, 0, 0, 0, NOMOVE | NOSIZE | NOACTIVATE);
    SetWindowPos(s.H, TOP, 0, 0, 0, 0, NOMOVE | NOSIZE | NOZORDER | NOACTIVATE | FRAMECHANGED);
  }

  /// Exactly as it was: styles, place, size, maximized or minimized, on its own monitor.
  bool Restore(Saved s) {
    if (IsHungAppWindow(s.H)) return false;
    Reframe(s);
    var rect = s.Rect;
    var p = s.Place;
    if (MonitorFromRect(ref rect, 0) == IntPtr.Zero && p.showCmd != SW_MINIMIZED) { // its monitor is gone
      rect = OnMain(p.showCmd == SW_MAXIMIZED ? p.normal : rect);
      p.normal = rect;
    }
    int show = p.showCmd;
    if (show == SW_MINIMIZED) { Minimize(s.H, p); return true; }
    p.showCmd = SW_SHOWNOACTIVATE;
    SetWindowPlacement(s.H, ref p);
    if (!s.Topmost) Raise(s.H);
    if (show == SW_MAXIMIZED) {
      // It maximizes on the monitor it is on: there first, whatever its normal place says.
      if (MonitorFromWindow(s.H, 2) != MonitorFromRect(ref rect, 2)) {
        var n = RectOf(s.H);
        SetWindowPos(s.H, TOP, rect.Left + Math.Max(0, (rect.W - n.W) / 2), rect.Top + Math.Max(0, (rect.H - n.H) / 2), 0, 0, NOSIZE | NOZORDER | NOACTIVATE);
      }
      ShowWindow(s.H, SW_MAXIMIZED);
      return true;
    }
    // The place itself too: a window snapped to a side is not where its "normal place" says. Twice at most again, for
    // a program that resizes itself when the DPI changes.
    for (int i = 0; i < 3; i++) {
      SetWindowPos(s.H, TOP, rect.Left, rect.Top, rect.W, rect.H, NOZORDER | NOACTIVATE);
      if (RectOf(s.H).Same(rect)) SetWindowPos(s.H, TOP, 0, 0, 0, 0, NOMOVE | NOSIZE | NOZORDER | NOACTIVATE | FRAMECHANGED);
      Thread.Sleep(40);
      if (RectOf(s.H).Same(rect)) break;
      SetWindowPos(s.H, TOP, rect.Left, rect.Top, 0, 0, NOSIZE | NOZORDER | NOACTIVATE); // a console: one at a time
    }
    return true;
  }

  /// Minimized, to open again later at its own place. It goes through that place first: some programs (WinForms ones)
  /// remember the size they had when they were minimized, whatever Windows is told.
  static void Minimize(IntPtr h, WINDOWPLACEMENT p) {
    p.showCmd = SW_SHOWNOACTIVATE;
    int flags = p.flags;
    p.flags = 0;
    for (int i = 0; i < 2; i++) SetWindowPlacement(h, ref p);
    p.showCmd = SW_SHOWMINNOACTIVE;
    p.flags = flags;
    SetWindowPlacement(h, ref p);
  }

  /// Minimized or hidden by its program: it stays so, and comes back later at its own place.
  void RestoreAsIs(Saved s) {
    Reframe(s);
    var p = s.Place;
    if (p.showCmd == SW_MAXIMIZED) p.flags |= 2; // restores to maximized
    if (IsIconic(s.H)) { Minimize(s.H, p); return; }
    p.showCmd = 0;
    SetWindowPlacement(s.H, ref p);
  }

  /// Dragged off the XENEON EDGE: it keeps the place the user gave it, with its frame and its size.
  void RestoreHere(Saved s) {
    Reframe(s);
    var now = RectOf(s.H);
    var size = s.Place.showCmd == SW_NORMAL ? s.Rect : s.Place.normal;
    var mon = InfoOf(MonitorFromWindow(s.H, 2)).rcWork;
    int w = Math.Min(size.W, mon.W), h = Math.Min(size.H, mon.H);
    // Under the cursor when it is there (it holds the title bar), else in the middle of what it covered.
    POINT c;
    c = Cursor();
    if (!mon.Has(c.X, c.Y)) { c.X = now.Left + now.W / 2; c.Y = now.Top; }
    int x = Math.Max(mon.Left, Math.Min(c.X - w / 2, mon.Right - w)), y = Math.Max(mon.Top, Math.Min(now.Top, mon.Bottom - h));
    SetWindowPos(s.H, TOP, x, y, w, h, NOZORDER | NOACTIVATE | FRAMECHANGED);
  }

  static RECT OnMain(RECT r) {
    var zero = RECT.At(0, 0, 1, 1);
    var work = InfoOf(MonitorFromRect(ref zero, 1)).rcWork;
    int w = Math.Min(r.W, work.W), h = Math.Min(r.H, work.H);
    return RECT.At(work.Left + (work.W - w) / 2, work.Top + (work.H - h) / 2, w, h);
  }

  // ---------- watching the placed window ----------

  void Watch() {
    var s = placed;
    if (s == null) { watch.Stop(); return; }
    if (!IsSame(s)) { Forget(); Event("gone", ",\"reason\":\"closed\""); return; }
    if (IsHungAppWindow(s.H)) return;
    if (IsIconic(s.H)) { RestoreAsIs(s); Forget(); Event("gone", ",\"reason\":\"minimized\""); return; }
    cloakCount = !IsWindowVisible(s.H) || Cloaked(s.H) ? cloakCount + 1 : 0;
    if (cloakCount >= 2) {
      // Closed to the notification area (hidden), or on another virtual desktop (cloaked: put back there).
      if (IsWindowVisible(s.H)) Restore(s); else RestoreAsIs(s);
      Forget();
      Event("gone", ",\"reason\":\"hidden\"");
      return;
    }
    offCount = !OnEdgeNow(s.H) && !InMoveSize(s.H) ? offCount + 1 : 0;
    if (offCount >= 2) { RestoreHere(s); Forget(); Event("gone", ",\"reason\":\"moved\""); return; }
    // Its taskbar button or Alt+Tab while the hub's window covers it: the user wants to see it.
    bool front = GetForegroundWindow() == s.H;
    if (front && !wasFront && covered) Event("wanted", "");
    wasFront = front;
  }

  static bool InMoveSize(IntPtr h) {
    uint pid;
    var info = new GUITHREADINFO();
    info.cbSize = Marshal.SizeOf(info);
    return GetGUIThreadInfo(GetWindowThreadProcessId(h, out pid), ref info) && (info.flags & 0x2) != 0;
  }

  // ---------- drag and drop ----------

  void SetDrop(bool on) {
    if (on && hook == IntPtr.Zero) {
      hookProc = OnMoveSize;
      hook = SetWinEventHook(0xA, 0xB, IntPtr.Zero, hookProc, 0, 0, 0x2); // move/size start and end, not ours
    } else if (!on && hook != IntPtr.Zero) {
      UnhookWinEvent(hook);
      hook = IntPtr.Zero;
      EndDrag();
    }
  }

  void OnMoveSize(IntPtr hookId, uint ev, IntPtr h, int obj, int child, uint thread, uint time) {
    if (obj != 0) return;
    try { if (ev == 0xA) StartDrag(GetAncestor(h, 2)); else Drop(); }
    catch (Exception e) { EndDrag(); Send("log drag: " + e.Message); }
  }

  void StartDrag(IntPtr h) {
    EndDrag();
    if (!hasEdge || (placed != null && placed.H == h) || !IsAppWindow(h) || IsElevated(h)) return;
    POINT c;
    c = Cursor();
    // Held by a border or a corner: a resize, not a move.
    IntPtr hit;
    SendMessageTimeout(h, 0x84, IntPtr.Zero, (IntPtr)((c.Y << 16) | (c.X & 0xFFFF)), 0x2, 100, out hit);
    drag = new Drag { H = h, Was = Capture(h), Start = c, Sizing = (long)hit >= 10 && (long)hit <= 17 };
    if (drag.Sizing) return;
    Dragging(true);
    dragTimer.Start();
  }

  void OnDrag() {
    if (drag == null) { dragTimer.Stop(); return; }
    if (!IsWindow(drag.H)) { EndDrag(); return; }
    POINT c;
    c = Cursor();
    bool moved = Math.Abs(c.X - drag.Start.X) + Math.Abs(c.Y - drag.Start.Y) > 8;
    bool hot = moved && edge.Has(c.X, c.Y);
    bool near = moved && c.X >= edge.Left - NEAR && c.X < edge.Right + NEAR && c.Y >= edge.Top - NEAR && c.Y < edge.Bottom + NEAR;
    if (near == drag.Near && hot == drag.Hot) return;
    drag.Near = near;
    drag.Hot = hot;
    Zone(near, hot);
  }

  void EndDrag() {
    if (drag == null) return;
    drag = null;
    dragTimer.Stop();
    Zone(false, false);
    Dragging(false);
  }

  void Drop() {
    var d = drag;
    if (d == null) return;
    if (!d.Sizing) OnDrag(); // where the cursor is now
    bool hot = d.Hot;
    // Escape puts the window back where the drag took it.
    bool cancelled = IsZoomed(d.H) ? d.Was.Place.showCmd == SW_MAXIMIZED && !OnEdgeNow(d.H) : RectOf(d.H).Same(d.Was.Rect);
    if (d.Sizing || !hot || cancelled) { EndDrag(); return; }
    dragTimer.Stop();
    Zone(false, false);
    drag = null;
    // Windows may snap the window to a side just after the drop: let it, then fill the screen. The mouse stays free
    // until then.
    var t = new System.Windows.Forms.Timer { Interval = 80 };
    t.Tick += (s, e) => {
      t.Dispose();
      try {
        string data, error = PlaceWindow(d.H, d.Was, out data);
        if (error == null) Event("dropped", ",\"window\":" + data);
        else Event("drop-failed", ",\"error\":" + Json(error) + ",\"title\":" + Json(TitleOf(d.H)));
      } catch (Exception x) { Send("log drop: " + x.Message); }
      finally { Dragging(false); }
    };
    t.Start();
  }

  // ---------- the open windows ----------

  string ListJson() {
    var list = new List<IntPtr>();
    EnumWindows((h, l) => { if (IsAppWindow(h)) list.Add(h); return true; }, IntPtr.Zero);
    var sb = new StringBuilder("[");
    foreach (var h in list) {
      if (sb.Length > 1) sb.Append(',');
      sb.Append(WindowJson(h));
    }
    return sb.Append(']').ToString();
  }

  /// A window of a program, as the taskbar counts them: visible (or minimized), titled, not a tool window or a popup of
  /// another one, not on another desktop, not the shell's nor the hub's.
  static bool IsAppWindow(IntPtr h) {
    if (!IsWindowVisible(h)) return false;
    int ex = GetWindowLong(h, GWL_EXSTYLE);
    if ((ex & WS_EX_TOOLWINDOW) != 0) return false;
    if (GetWindow(h, 4) != IntPtr.Zero && (ex & WS_EX_APPWINDOW) == 0) return false;
    if (Cloaked(h) && !IsIconic(h)) return false;
    if (TitleOf(h).Length == 0) return false;
    string c = ClassOf(h);
    if (c == "Progman" || c == "WorkerW" || c.StartsWith("Shell_")) return false;
    string exe = Path.GetFileNameWithoutExtension(ExeOf(PidOf(h)) ?? "").ToLowerInvariant();
    return exe != "icue" && exe != "textinputhost" && exe != "raidtechedgehub";
  }

  string WindowJson(IntPtr h) {
    uint pid = PidOf(h);
    var app = AppOf(h);
    return "{\"id\":\"" + h.ToInt64() + "\",\"title\":" + Json(TitleOf(h)) + ",\"app\":" + Json(app[1]) + ",\"pid\":" + pid
      + (app[0] == null ? "" : ",\"exe\":" + Json(app[0])) + (app[2] == null ? "" : ",\"icon\":" + Json(app[2]))
      + (IsIconic(h) ? ",\"minimized\":true" : "") + (IsElevated(h) ? ",\"elevated\":true" : "") + "}";
  }

  string PlacedJson(IntPtr h) {
    var r = RectOf(h);
    string w = WindowJson(h);
    return w.Substring(0, w.Length - 1) + ",\"filled\":" + (Fills(h) ? "true" : "false") + ",\"width\":" + r.W + ",\"height\":" + r.H + "}";
  }

  /// The program behind a window: its exe, its name, its icon (PNG in base64). Kept once read.
  static string[] AppOf(IntPtr h) {
    uint pid = PidOf(h);
    // A Store app's window belongs to Windows' frame host: the app itself is the one of the window inside.
    if (ClassOf(h) == "ApplicationFrameWindow") {
      uint own = pid;
      EnumChildWindows(h, (c, l) => { uint p = PidOf(c); if (p != own) pid = p; return pid == own; }, IntPtr.Zero);
    }
    string exe = ExeOf(pid), id = AppIdOf(pid), key = (id ?? exe ?? "") + "";
    string[] app;
    if (key.Length > 0 && apps.TryGetValue(key, out app)) return app;
    string name = null;
    try { if (exe != null) name = FileVersionInfo.GetVersionInfo(exe).FileDescription; } catch (IOException) { }
    if (string.IsNullOrWhiteSpace(name)) name = exe != null ? Path.GetFileNameWithoutExtension(exe) : TitleOf(h);
    if (id != null && ClassOf(h) == "ApplicationFrameWindow") name = TitleOf(h);
    string icon = null;
    if (id != null) icon = ShellIcon.Png("shell:AppsFolder\\" + id, 64);
    if (icon == null && exe != null) icon = ShellIcon.Png(exe, 64);
    app = new[] { exe, name.Trim(), icon };
    if (key.Length > 0) apps[key] = app;
    return app;
  }

  static string AppIdOf(uint pid) {
    var p = OpenProcess(0x1000, false, pid);
    if (p == IntPtr.Zero) return null;
    try {
      uint len = 512;
      var sb = new StringBuilder((int)len);
      return GetApplicationUserModelId(p, ref len, sb) == 0 ? sb.ToString() : null;
    } finally { CloseHandle(p); }
  }

  static string ExeOf(uint pid) {
    var p = OpenProcess(0x1000, false, pid);
    if (p == IntPtr.Zero) return null;
    try {
      int len = 1024;
      var sb = new StringBuilder(len);
      return QueryFullProcessImageName(p, 0, sb, ref len) ? sb.ToString() : null;
    } finally { CloseHandle(p); }
  }

  /// Runs with more rights than the hub (as administrator): Windows would ignore whatever we ask its window.
  static bool IsElevated(IntPtr h) {
    int theirs = Integrity(PidOf(h)), ours = Integrity((uint)Process.GetCurrentProcess().Id);
    return theirs == DENIED || (theirs > 0 && theirs > ours);
  }

  const int DENIED = -1;
  /// The integrity level of a process (0x2000 for a normal one, 0x3000 as administrator); 0 when it cannot be told.
  static int Integrity(uint pid) {
    var p = OpenProcess(0x1000, false, pid);
    if (p == IntPtr.Zero) return 0;
    IntPtr token = IntPtr.Zero, buf = IntPtr.Zero;
    try {
      if (!OpenProcessToken(p, 0x8, out token)) return Marshal.GetLastWin32Error() == 5 ? DENIED : 0;
      int size;
      GetTokenInformation(token, 25, IntPtr.Zero, 0, out size);
      buf = Marshal.AllocHGlobal(size);
      if (!GetTokenInformation(token, 25, buf, size, out size)) return 0;
      var sid = Marshal.ReadIntPtr(buf);
      return Marshal.ReadInt32(GetSidSubAuthority(sid, (uint)(Marshal.ReadByte(GetSidSubAuthorityCount(sid)) - 1)));
    } finally {
      if (buf != IntPtr.Zero) Marshal.FreeHGlobal(buf);
      if (token != IntPtr.Zero) CloseHandle(token);
      CloseHandle(p);
    }
  }

  // ---------- small readings ----------

  static RECT RectOf(IntPtr h) { RECT r; GetWindowRect(h, out r); return r; }
  static RECT ClientOf(IntPtr h) {
    RECT r;
    GetClientRect(h, out r);
    var p = new POINT();
    ClientToScreen(h, ref p);
    return RECT.At(p.X, p.Y, r.W, r.H);
  }
  static uint PidOf(IntPtr h) { uint pid; GetWindowThreadProcessId(h, out pid); return pid; }
  static string TitleOf(IntPtr h) { var s = new StringBuilder(256); GetWindowText(h, s, 256); return s.ToString().Trim(); }
  static string ClassOf(IntPtr h) { var s = new StringBuilder(128); GetClassName(h, s, 128); return s.ToString(); }
  static bool Cloaked(IntPtr h) { int v; return DwmGetWindowAttribute(h, 14, out v, 4) == 0 && v != 0; }
  static MONITORINFOEX InfoOf(IntPtr mon) { var i = new MONITORINFOEX(); i.cbSize = Marshal.SizeOf(i); GetMonitorInfo(mon, ref i); return i; }
  static WINDOWPLACEMENT PlacementOf(IntPtr h) {
    var p = new WINDOWPLACEMENT();
    p.length = Marshal.SizeOf(p);
    GetWindowPlacement(h, ref p);
    return p;
  }

  static long BornOf(uint pid) {
    var p = OpenProcess(0x1000, false, pid);
    if (p == IntPtr.Zero) return 0;
    long born, a, b, c;
    bool ok = GetProcessTimes(p, out born, out a, out b, out c);
    CloseHandle(p);
    return ok ? born : 0;
  }

  static Saved Capture(IntPtr h) {
    uint pid = PidOf(h);
    return new Saved { H = h, Pid = pid, Born = BornOf(pid), Topmost = (GetWindowLong(h, GWL_EXSTYLE) & WS_EX_TOPMOST) != 0, Place = PlacementOf(h), Rect = RectOf(h) };
  }

  /// Still the same window (Windows gives a closed window's handle to another one some day).
  bool IsSame(Saved s) { return IsWindow(s.H) && PidOf(s.H) == s.Pid && BornOf(s.Pid) == s.Born; }

  // ---------- the file ----------

  void Write(Saved s) {
    var p = s.Place;
    var n = new long[] { 1, s.H.ToInt64(), s.Pid, s.Born, s.Style, s.Ex, s.Topmost ? 1 : 0, p.flags, p.showCmd, p.min.X, p.min.Y, p.max.X, p.max.Y,
      p.normal.Left, p.normal.Top, p.normal.Right, p.normal.Bottom, s.Rect.Left, s.Rect.Top, s.Rect.Right, s.Rect.Bottom };
    Directory.CreateDirectory(Path.GetDirectoryName(journal));
    File.WriteAllText(journal, string.Join(" ", Array.ConvertAll(n, v => v.ToString(CultureInfo.InvariantCulture))));
  }

  static Saved Read(string journal) {
    try {
      if (!File.Exists(journal)) return null;
      var n = Array.ConvertAll(File.ReadAllText(journal).Trim().Split(' '), v => long.Parse(v, CultureInfo.InvariantCulture));
      if (n.Length != 21 || n[0] != 1) return null;
      var p = new WINDOWPLACEMENT { flags = (int)n[7], showCmd = (int)n[8] };
      p.length = Marshal.SizeOf(p);
      p.min = new POINT { X = (int)n[9], Y = (int)n[10] };
      p.max = new POINT { X = (int)n[11], Y = (int)n[12] };
      p.normal = new RECT { Left = (int)n[13], Top = (int)n[14], Right = (int)n[15], Bottom = (int)n[16] };
      return new Saved { H = (IntPtr)n[1], Pid = (uint)n[2], Born = n[3], Style = (int)n[4], Ex = (int)n[5], Topmost = n[6] == 1, Place = p,
        Rect = new RECT { Left = (int)n[17], Top = (int)n[18], Right = (int)n[19], Bottom = (int)n[20] } };
    } catch (IOException) { return null; } catch (FormatException) { return null; } catch (OverflowException) { return null; }
  }

  /// A JSON string, plain ASCII (whatever the console's encoding).
  static string Json(string s) {
    var sb = new StringBuilder("\"");
    foreach (char c in s ?? "") {
      if (c == '"' || c == '\\') sb.Append('\\').Append(c);
      else if (c < 32 || c > 126) sb.Append("\\u").Append(((int)c).ToString("x4"));
      else sb.Append(c);
    }
    return sb.Append('"').ToString();
  }
}

/// The icon Windows shows for a program or a Store app, as a PNG in base64.
public static class ShellIcon {
  [ComImport, Guid("bcc18b79-ba16-442f-80c4-8a59c30c463b"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IShellItemImageFactory { [PreserveSig] int GetImage(SIZE size, int flags, out IntPtr bmp); }
  [StructLayout(LayoutKind.Sequential)] struct SIZE { public int cx, cy; }
  [DllImport("shell32.dll", CharSet = CharSet.Unicode, PreserveSig = false)]
  static extern void SHCreateItemFromParsingName(string path, IntPtr ctx, [MarshalAs(UnmanagedType.LPStruct)] Guid iid, out IShellItemImageFactory item);
  [DllImport("gdi32.dll")] static extern bool DeleteObject(IntPtr h);

  public static string Png(string path, int size) {
    try {
      IShellItemImageFactory item;
      SHCreateItemFromParsingName(path, IntPtr.Zero, typeof(IShellItemImageFactory).GUID, out item);
      IntPtr handle;
      if (item.GetImage(new SIZE { cx = size, cy = size }, 0x4, out handle) != 0) return null;
      try {
        using (var raw = Image.FromHbitmap(handle)) {
          var d = raw.LockBits(new Rectangle(0, 0, raw.Width, raw.Height), ImageLockMode.ReadOnly, raw.PixelFormat);
          try {
            using (var argb = new Bitmap(d.Width, d.Height, d.Stride, PixelFormat.Format32bppArgb, d.Scan0))
            using (var ms = new MemoryStream()) {
              argb.Save(ms, ImageFormat.Png);
              return Convert.ToBase64String(ms.ToArray());
            }
          } finally { raw.UnlockBits(d); }
        }
      } finally { DeleteObject(handle); }
    } catch (Exception) { return null; } // no icon: the interface draws a letter
  }
}

/// A window Windows draws from a picture with its own alpha per pixel: topmost, never takes the focus, not in the taskbar.
public abstract class LayeredForm : Form {
  const int WS_EX_TOPMOST = 0x8, WS_EX_TOOLWINDOW = 0x80, WS_EX_LAYERED = 0x80000, WS_EX_NOACTIVATE = 0x08000000;
  const int ULW_ALPHA = 2;
  const byte AC_SRC_ALPHA = 1;
  [StructLayout(LayoutKind.Sequential, Pack = 1)] struct BLENDFUNCTION { public byte Op, Flags, Alpha, Format; }
  [DllImport("user32.dll", SetLastError = true)] static extern bool UpdateLayeredWindow(IntPtr h, IntPtr dst, IntPtr pos, ref Size size, IntPtr src, ref Point srcPos, int key, ref BLENDFUNCTION blend, int flags);
  [DllImport("gdi32.dll")] static extern IntPtr CreateCompatibleDC(IntPtr dc);
  [DllImport("gdi32.dll")] static extern bool DeleteDC(IntPtr dc);
  [DllImport("gdi32.dll")] static extern IntPtr SelectObject(IntPtr dc, IntPtr o);
  [DllImport("gdi32.dll")] static extern bool DeleteObject(IntPtr o);

  protected LayeredForm() {
    FormBorderStyle = FormBorderStyle.None;
    ShowInTaskbar = false;
    StartPosition = FormStartPosition.Manual;
    TopMost = true;
    Text = "Raidtech Edge";
  }

  protected override bool ShowWithoutActivation { get { return true; } }

  protected override CreateParams CreateParams {
    get {
      var cp = base.CreateParams;
      cp.ExStyle |= WS_EX_TOPMOST | WS_EX_TOOLWINDOW | WS_EX_LAYERED | WS_EX_NOACTIVATE;
      return cp;
    }
  }

  protected abstract void Draw(Graphics g);

  /// Hands the picture to Windows, which keeps it: a layered window gets no paint message.
  protected void Redraw() {
    using (var bmp = new Bitmap(Width, Height, PixelFormat.Format32bppPArgb)) {
      using (var g = Graphics.FromImage(bmp)) Draw(g);
      IntPtr dc = CreateCompatibleDC(IntPtr.Zero), picture = bmp.GetHbitmap(Color.FromArgb(0)), before = SelectObject(dc, picture);
      try {
        var size = new Size(Width, Height);
        var origin = Point.Empty;
        var blend = new BLENDFUNCTION { Alpha = 255, Format = AC_SRC_ALPHA };
        UpdateLayeredWindow(Handle, IntPtr.Zero, IntPtr.Zero, ref size, dc, ref origin, 0, ref blend, ULW_ALPHA);
      } finally {
        SelectObject(dc, before);
        DeleteObject(picture);
        DeleteDC(dc);
      }
    }
  }
}

/// Where to drop a dragged window: over the whole XENEON EDGE while the cursor brings one near it, lit up once the
/// cursor is on it. Everything goes through it (WS_EX_TRANSPARENT).
public class DropZone : LayeredForm {
  static readonly Color Accent = Color.FromArgb(124, 92, 255), Ink = Color.FromArgb(232, 236, 244);
  bool hot;
  string words = "";

  protected override CreateParams CreateParams {
    get { var cp = base.CreateParams; cp.ExStyle |= 0x20; return cp; }
  }

  public void ShowOn(Rectangle screen, bool lit, string text) {
    bool same = Visible && Bounds == screen && lit == hot && text == words;
    hot = lit;
    words = text;
    if (Bounds != screen) Bounds = screen;
    if (!Visible) Show();
    if (!same) Redraw();
  }

  protected override void Draw(Graphics g) {
    g.SmoothingMode = SmoothingMode.AntiAlias;
    g.TextRenderingHint = System.Drawing.Text.TextRenderingHint.AntiAliasGridFit;
    g.Clear(Color.FromArgb(hot ? 178 : 140, 0, 0, 0));
    int unit = Math.Min(Width, Height), pad = unit / 36, radius = 44;
    var r = new Rectangle(pad, pad, Width - 2 * pad - 1, Height - 2 * pad - 1);
    using (var path = new GraphicsPath()) {
      path.AddArc(r.Left, r.Top, radius, radius, 180, 90);
      path.AddArc(r.Right - radius, r.Top, radius, radius, 270, 90);
      path.AddArc(r.Right - radius, r.Bottom - radius, radius, radius, 0, 90);
      path.AddArc(r.Left, r.Bottom - radius, radius, radius, 90, 90);
      path.CloseFigure();
      if (hot) using (var b = new SolidBrush(Color.FromArgb(71, Accent))) g.FillPath(b, path);
      using (var pen = new Pen(hot ? Accent : Color.FromArgb(120, Ink), hot ? 4 : 2)) g.DrawPath(pen, path);
    }
    using (var font = new Font("Segoe UI Semibold", Math.Max(24, unit / 16), GraphicsUnit.Pixel))
    using (var brush = new SolidBrush(Ink))
    using (var center = new StringFormat { Alignment = StringAlignment.Center, LineAlignment = StringAlignment.Center })
      g.DrawString(words, font, brush, new RectangleF(pad * 3, pad * 3, Width - 6 * pad, Height - 6 * pad), center);
  }
}
