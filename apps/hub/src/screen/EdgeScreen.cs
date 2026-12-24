// Raidtech Edge Hub - the window that shows the interface on the XENEON EDGE, without iCUE.
// Compiled at start by screen.ps1 (Add-Type, .NET Framework + WebView2 WinForms).
//
// - Borderless, topmost, covers the whole XENEON EDGE; hidden while no XENEON EDGE is connected.
// - Never takes the focus when touched (WS_EX_NOACTIVATE, MA_NOACTIVATE, PA_NOACTIVATE): the game or app
//   on the main screen keeps it. Exception: while a text field of the page has the focus ("keyboard mode"),
//   the window becomes active so typing works, then gives the focus back to the previous window.
// - Optionally keeps the mouse off the XENEON EDGE (MouseFence): the cursor stops at its border, touch still works.
// - Can step aside for another program's window on the XENEON EDGE (an Edge asks): the window hides and a thin strip
//   (AsideStrip) stays on the dock's side; a swipe from it brings the window back ("swipe-back" to the hub).
// - Puts another program's window full screen on the XENEON EDGE and back (WindowPlacer.cs), and shows where to drop
//   one dragged there.
// - Talks to the hub through stdout (one line per event, "log ..." / "fatal ..." / "swipe-back" / "win {json}").
using System;
using System.Drawing;
using System.Runtime.InteropServices;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Win32;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

public class EdgeScreenForm : Form {
  const int WS_EX_TOPMOST = 0x8, WS_EX_TOOLWINDOW = 0x80, WS_EX_NOACTIVATE = 0x08000000;
  const int GWL_EXSTYLE = -20;
  const int WM_MOUSEACTIVATE = 0x21, WM_POINTERACTIVATE = 0x24B, MA_NOACTIVATE = 3, PA_NOACTIVATE = 3;
  const int VK_MENU = 0x12, KEYEVENTF_KEYUP = 0x2;

  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsWindow(IntPtr h);
  [DllImport("user32.dll")] static extern int GetWindowLong(IntPtr h, int i);
  [DllImport("user32.dll")] static extern int SetWindowLong(IntPtr h, int i, int v);
  [DllImport("user32.dll")] static extern void keybd_event(byte vk, byte scan, int flags, UIntPtr extra);

  readonly WebView2 view;
  readonly string url, dataDir;
  readonly System.Windows.Forms.Timer retry = new System.Windows.Forms.Timer();
  readonly MouseFence fence = new MouseFence();
  readonly AsideStrip strip = new AsideStrip();
  readonly DropZone zone = new DropZone();
  readonly WindowPlacer windows;
  readonly System.Windows.Forms.Timer said = new System.Windows.Forms.Timer();
  string dropWords = "";
  bool wanted = true, keyboard, ready, blockMouse, aside;
  IntPtr previous = IntPtr.Zero;

  public Action<string> Send = delegate { };

  public EdgeScreenForm(string url, string dataDir, string journal) {
    this.url = url;
    this.dataDir = dataDir;
    windows = new WindowPlacer(journal);
    FormBorderStyle = FormBorderStyle.None;
    ShowInTaskbar = false;
    StartPosition = FormStartPosition.Manual;
    BackColor = Color.FromArgb(11, 13, 18);
    TopMost = true;
    Text = "Raidtech Edge";
    view = new WebView2();
    view.Dock = DockStyle.Fill;
    view.DefaultBackgroundColor = BackColor;
    Controls.Add(view);
    // The hub may not serve the page yet (it starts first, but this keeps the window useful if it restarts).
    retry.Interval = 3000;
    retry.Tick += (s, e) => { retry.Stop(); if (view.CoreWebView2 != null) view.CoreWebView2.Navigate(url); };
    SystemEvents.DisplaySettingsChanged += (s, e) => BeginInvoke((Action)Place);
    strip.Swiped += () => {
      if (!aside) return;
      aside = false;
      Send("log swiped back from the strip");
      Place();
      Send("swipe-back");
    };
    // The placer works on its own thread; the hub's pipe and the forms belong to this one.
    windows.Send = line => OnUi(() => Send(line));
    windows.Dragging = on => fence.Open = on;
    windows.Zone = (visible, hot) => OnUi(() => ShowZone(visible, hot, dropWords));
    said.Interval = 3500;
    said.Tick += (s, e) => { said.Stop(); zone.Hide(); };
  }

  void OnUi(Action a) {
    try { BeginInvoke(a); } catch (InvalidOperationException) { } // closing
  }

  void ShowZone(bool visible, bool hot, string words) {
    said.Stop();
    var screen = visible ? EdgeMonitor.Find() : null;
    if (screen != null) zone.ShowOn(screen.Bounds, hot, words); else zone.Hide();
  }

  bool windowsStarted;
  protected override void OnHandleCreated(EventArgs e) {
    base.OnHandleCreated(e);
    if (windowsStarted) return;
    windowsStarted = true;
    windows.Start();
  }

  /// A command about the other programs' windows, answered with a "win {json}" line (see WindowPlacer.Command).
  public void WindowCommand(int id, string op, string window, string text) {
    if (op == "drop") dropWords = text ?? "";
    // Why a window dropped there was not taken, where the user is looking.
    if (op == "say") {
      ShowZone(true, false, text ?? "");
      said.Start();
      Send("win {\"id\":" + id + ",\"data\":null}");
      return;
    }
    windows.Command(id, op, window ?? "", text ?? "");
  }

  /// The script that gives a window back if this process is killed (screen.ps1 -Recover -After).
  public void GuardWith(string script) { windows.GuardScript = script; }

  /// The hub stops: the window it placed goes back first.
  public void ReleaseWindows() { windows.Stop(); }

  protected override bool ShowWithoutActivation { get { return true; } }

  protected override CreateParams CreateParams {
    get {
      var cp = base.CreateParams;
      cp.ExStyle |= WS_EX_TOPMOST | WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE;
      return cp;
    }
  }

  protected override void WndProc(ref Message m) {
    if (!keyboard && m.Msg == WM_MOUSEACTIVATE) { m.Result = (IntPtr)MA_NOACTIVATE; return; }
    if (!keyboard && m.Msg == WM_POINTERACTIVATE) { m.Result = (IntPtr)PA_NOACTIVATE; return; }
    base.WndProc(ref m);
  }

  /// Puts the window on the XENEON EDGE, or hides it when there is none (or the hub turned it off).
  public void Place() {
    var screen = EdgeMonitor.Find();
    if (screen == null || !wanted || aside) {
      if (Visible) {
        Hide();
        Send(screen == null ? "log XENEON EDGE not found, window hidden" : aside ? "log window stepped aside" : "log window hidden");
      }
      if (screen != null && wanted && aside) strip.PlaceOn(screen.Bounds); else strip.Hide();
    } else {
      strip.Hide();
      if (Bounds != screen.Bounds) Bounds = screen.Bounds;
      if (!Visible) {
        Show();
        Send("log on " + screen.DeviceName + " " + screen.Bounds.Width + "x" + screen.Bounds.Height);
        if (!ready) Start();
      }
    }
    UpdateFence();
    windows.SetEdge(screen != null && wanted ? screen.DeviceName : null, !aside);
  }

  public void SetWanted(bool on) { wanted = on; Place(); }

  /// Steps aside for another program's window (only the strip stays), or back in full.
  public void SetAside(bool on) {
    if (on == aside) return;
    aside = on;
    Place();
  }

  /// Mouse kept off the XENEON EDGE (touch only) while the window is on it.
  public void SetBlockMouse(bool on) {
    if (on == blockMouse) return;
    blockMouse = on;
    Send("log mouse " + (on ? "kept off the XENEON EDGE (touch only)" : "allowed on the XENEON EDGE"));
    UpdateFence();
  }

  void UpdateFence() {
    if (blockMouse && Visible) fence.Enable(Handle); else fence.Disable();
  }

  public void Reload() { if (view.CoreWebView2 != null) view.CoreWebView2.Reload(); }

  async void Start() {
    ready = true;
    try {
      var env = await CoreWebView2Environment.CreateAsync(null, dataDir);
      await view.EnsureCoreWebView2Async(env);
      var core = view.CoreWebView2;
      var s = core.Settings;
      s.AreDefaultContextMenusEnabled = false;
      s.AreDevToolsEnabled = false;
      s.IsZoomControlEnabled = false;
      s.IsPinchZoomEnabled = false;
      s.IsSwipeNavigationEnabled = false;
      s.AreBrowserAcceleratorKeysEnabled = false;
      s.IsStatusBarEnabled = false;
      s.IsGeneralAutofillEnabled = false;
      s.IsPasswordAutosaveEnabled = false;
      core.NavigationCompleted += (o, e) => {
        if (!e.IsSuccess) { Send("log page not loaded (" + e.WebErrorStatus + "), retrying"); retry.Start(); }
      };
      // Links that try to open a window: never inside the Edge window.
      core.NewWindowRequested += (o, e) => { e.Handled = true; };
      core.ProcessFailed += (o, e) => {
        Send("log WebView2 process failed: " + e.ProcessFailedKind);
        if (e.ProcessFailedKind == CoreWebView2ProcessFailedKind.BrowserProcessExited) {
          Send("fatal browser process exited");
          ReleaseWindows();
          Application.Exit();
        } else if (e.ProcessFailedKind == CoreWebView2ProcessFailedKind.RenderProcessExited
                   || e.ProcessFailedKind == CoreWebView2ProcessFailedKind.RenderProcessUnresponsive) {
          core.Reload();
        }
      };
      core.WebMessageReceived += (o, e) => OnPageMessage(e.TryGetWebMessageAsString());
      core.Navigate(url);
    } catch (Exception e) {
      Send("fatal WebView2 unavailable: " + e.Message);
      ReleaseWindows();
      Application.Exit();
    }
  }

  /// "keyboard:on" when a text field of the page gets the focus, "keyboard:off" when it loses it.
  void OnPageMessage(string msg) {
    if (msg == "keyboard:on" && !keyboard) {
      keyboard = true;
      var fg = GetForegroundWindow();
      if (fg != Handle) previous = fg;
      SetWindowLong(Handle, GWL_EXSTYLE, GetWindowLong(Handle, GWL_EXSTYLE) & ~WS_EX_NOACTIVATE);
      // Windows only lets the foreground app hand the focus over; a synthetic Alt press unlocks it.
      if (!SetForegroundWindow(Handle)) {
        keybd_event(VK_MENU, 0, 0, UIntPtr.Zero);
        keybd_event(VK_MENU, 0, KEYEVENTF_KEYUP, UIntPtr.Zero);
        SetForegroundWindow(Handle);
      }
      view.Focus();
    } else if (msg == "keyboard:off" && keyboard) {
      keyboard = false;
      SetWindowLong(Handle, GWL_EXSTYLE, GetWindowLong(Handle, GWL_EXSTYLE) | WS_EX_NOACTIVATE);
      // Give the focus back to the game or app that had it, if we still hold it.
      if (GetForegroundWindow() == Handle && previous != IntPtr.Zero && IsWindow(previous)) SetForegroundWindow(previous);
      previous = IntPtr.Zero;
    }
  }
}

/// The strip left on the dock's side of the XENEON EDGE while the window steps aside: left when the screen is wide,
/// at the bottom when it is upright (where the interface puts its dock). Topmost over the other program's window,
/// never takes the focus. A swipe from it toward the middle of the screen (touch, pen or mouse) raises Swiped;
/// a tap does nothing, so a touch on the other program's edge never pulls the hub back by accident.
/// Only the grip shows: a layered window with its own alpha per pixel, the rest at 1/255, which the eye cannot see
/// but Windows still counts as the window (at 0, touches would fall through to the program below).
public class AsideStrip : LayeredForm {
  const int WM_MOUSEACTIVATE = 0x21, WM_POINTERACTIVATE = 0x24B, MA_NOACTIVATE = 3, PA_NOACTIVATE = 3;
  const int WM_POINTERUPDATE = 0x245, WM_POINTERDOWN = 0x246, WM_POINTERUP = 0x247;
  const int WM_MOUSEMOVE = 0x200, WM_LBUTTONDOWN = 0x201, WM_LBUTTONUP = 0x202;
  /// Thickness of the strip and how far a swipe must go, in pixels of the XENEON EDGE (about 3.5 mm and 7 mm).
  public const int THICK = 24, SWIPE = 48;

  public event Action Swiped = delegate { };
  bool upright, down;
  Point start;

  public void PlaceOn(Rectangle screen) {
    upright = screen.Height > screen.Width;
    var b = upright
      ? new Rectangle(screen.Left, screen.Bottom - THICK, screen.Width, THICK)
      : new Rectangle(screen.Left, screen.Top, THICK, screen.Height);
    if (Bounds != b) Bounds = b;
    if (!Visible) Show();
    Redraw();
  }

  protected override void Draw(Graphics g) {
    g.Clear(Color.FromArgb(1, 0, 0, 0));
    DrawGrip(g);
  }

  /// A short grip in the middle of the strip, so it reads as something to pull.
  void DrawGrip(Graphics g) {
    g.SmoothingMode = System.Drawing.Drawing2D.SmoothingMode.AntiAlias;
    int len = Math.Min(96, (upright ? Width : Height) / 4), w = 6;
    var r = upright
      ? new Rectangle((Width - len) / 2, (Height - w) / 2, len, w)
      : new Rectangle((Width - w) / 2, (Height - len) / 2, w, len);
    using (var path = new System.Drawing.Drawing2D.GraphicsPath()) {
      path.AddArc(r.Left, r.Top, w, w, upright ? 90 : 180, 180);
      if (upright) path.AddArc(r.Right - w, r.Top, w, w, 270, 180);
      else path.AddArc(r.Left, r.Bottom - w, w, w, 0, 180);
      path.CloseFigure();
      using (var b = new SolidBrush(Color.FromArgb(150, 236, 238, 243))) g.FillPath(b, path);
    }
  }

  static Point PointOf(IntPtr lParam) {
    long v = lParam.ToInt64();
    return new Point((short)(v & 0xFFFF), (short)((v >> 16) & 0xFFFF));
  }

  void Begin(Point p) { down = true; start = p; }

  void Drag(Point p) {
    if (!down) return;
    int inward = upright ? start.Y - p.Y : p.X - start.X;
    if (inward >= SWIPE) { down = false; Swiped(); }
  }

  protected override void WndProc(ref Message m) {
    switch (m.Msg) {
      case WM_MOUSEACTIVATE: m.Result = (IntPtr)MA_NOACTIVATE; return;
      case WM_POINTERACTIVATE: m.Result = (IntPtr)PA_NOACTIVATE; return;
      // Touch and pen: screen coordinates; the contact stays captured by this window while the finger moves on.
      case WM_POINTERDOWN: Begin(PointOf(m.LParam)); break;
      case WM_POINTERUPDATE: Drag(PointOf(m.LParam)); break;
      case WM_POINTERUP: down = false; break;
      // The mouse (client coordinates, captured while the button is held).
      case WM_LBUTTONDOWN: Capture = true; Begin(PointToScreen(PointOf(m.LParam))); break;
      case WM_MOUSEMOVE: Drag(PointToScreen(PointOf(m.LParam))); break;
      case WM_LBUTTONUP: Capture = false; down = false; break;
    }
    base.WndProc(ref m);
  }
}

/// Keeps the mouse off the monitor of a window: a low-level mouse hook on its own thread (so a busy page never
/// slows the cursor down) swallows mouse input that would land on that monitor and puts the cursor back at
/// its border. Touch input (mouse messages Windows makes from touch or pen, signature 0xFF5157xx) goes through.
/// The thread is per-monitor DPI aware: hook, cursor and monitor coordinates are all physical pixels.
public class MouseFence {
  const int WH_MOUSE_LL = 14, WM_MOUSEMOVE = 0x200, WM_QUIT = 0x12, WM_APP = 0x8000;
  const int MONITOR_DEFAULTTONULL = 0, MONITOR_DEFAULTTONEAREST = 2;
  const ulong SIGNATURE_MASK = 0xFFFFFF00, TOUCH_OR_PEN = 0xFF515700;

  [StructLayout(LayoutKind.Sequential)] struct POINT { public int X, Y; }
  [StructLayout(LayoutKind.Sequential)] struct RECT { public int Left, Top, Right, Bottom; }
  [StructLayout(LayoutKind.Sequential)] struct MONITORINFO { public int cbSize; public RECT rcMonitor, rcWork; public int dwFlags; }
  [StructLayout(LayoutKind.Sequential)] struct MSLLHOOKSTRUCT { public POINT pt; public int mouseData, flags, time; public UIntPtr dwExtraInfo; }
  [StructLayout(LayoutKind.Sequential)] struct MSG { public IntPtr hwnd; public uint message; public IntPtr wParam, lParam; public uint time; public POINT pt; }
  delegate IntPtr HookProc(int code, IntPtr wParam, IntPtr lParam);

  [DllImport("user32.dll", SetLastError = true)] static extern IntPtr SetWindowsHookEx(int id, HookProc fn, IntPtr mod, uint thread);
  [DllImport("user32.dll")] static extern bool UnhookWindowsHookEx(IntPtr hook);
  [DllImport("user32.dll")] static extern IntPtr CallNextHookEx(IntPtr hook, int code, IntPtr wParam, IntPtr lParam);
  [DllImport("user32.dll")] static extern int GetMessage(out MSG msg, IntPtr hwnd, uint min, uint max);
  [DllImport("user32.dll")] static extern bool PeekMessage(out MSG msg, IntPtr hwnd, uint min, uint max, uint remove);
  [DllImport("user32.dll")] static extern bool PostThreadMessage(uint thread, uint msg, IntPtr wParam, IntPtr lParam);
  [DllImport("user32.dll")] static extern bool GetCursorPos(out POINT p);
  [DllImport("user32.dll")] static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] static extern IntPtr MonitorFromWindow(IntPtr hwnd, int flags);
  [DllImport("user32.dll")] static extern IntPtr MonitorFromPoint(POINT pt, int flags);
  [DllImport("user32.dll")] static extern bool GetMonitorInfo(IntPtr monitor, ref MONITORINFO info);
  [DllImport("user32.dll")] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr context);
  [DllImport("kernel32.dll")] static extern uint GetCurrentThreadId();
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern IntPtr GetModuleHandle(string name);

  readonly object gate = new object();
  Thread thread;
  uint threadId;
  volatile IntPtr target;
  /// Lets the mouse through for a while: a window is being dragged, maybe onto the XENEON EDGE.
  public volatile bool Open;
  // Used on the hook thread only.
  RECT area;
  bool hasArea, hasOutside;
  POINT lastOutside;

  /// Starts fencing the monitor of `hwnd`, or re-reads its bounds when already running (display change).
  public void Enable(IntPtr hwnd) {
    lock (gate) {
      target = hwnd;
      if (thread != null) { PostThreadMessage(threadId, WM_APP, IntPtr.Zero, IntPtr.Zero); return; }
      var started = new ManualResetEvent(false);
      thread = new Thread(() => Run(started));
      thread.IsBackground = true;
      thread.Start();
      started.WaitOne(2000);
    }
  }

  public void Disable() {
    lock (gate) {
      if (thread == null) return;
      PostThreadMessage(threadId, WM_QUIT, IntPtr.Zero, IntPtr.Zero);
      thread = null;
    }
  }

  void Run(ManualResetEvent started) {
    try { SetThreadDpiAwarenessContext((IntPtr)(-4)); } catch (EntryPointNotFoundException) { } // per monitor v2 (Windows 10 1703+)
    MSG msg;
    PeekMessage(out msg, IntPtr.Zero, 0, 0, 0); // creates the queue before anyone posts to it
    threadId = GetCurrentThreadId();
    Refresh();
    HookProc proc = OnMouse;
    var hook = SetWindowsHookEx(WH_MOUSE_LL, proc, GetModuleHandle(null), 0);
    started.Set();
    if (hook == IntPtr.Zero) return;
    while (GetMessage(out msg, IntPtr.Zero, 0, 0) > 0) {
      if (msg.message == WM_APP) Refresh();
    }
    UnhookWindowsHookEx(hook);
    GC.KeepAlive(proc);
  }

  void Refresh() {
    var mon = MonitorFromWindow(target, MONITOR_DEFAULTTONULL);
    var info = new MONITORINFO();
    info.cbSize = Marshal.SizeOf(info);
    hasArea = mon != IntPtr.Zero && GetMonitorInfo(mon, ref info);
    if (hasArea) area = info.rcMonitor;
  }

  bool Inside(POINT p) {
    return hasArea && p.X >= area.Left && p.X < area.Right && p.Y >= area.Top && p.Y < area.Bottom;
  }

  static bool OnSomeMonitor(POINT p) { return MonitorFromPoint(p, MONITOR_DEFAULTTONULL) != IntPtr.Zero; }

  static RECT MonitorOf(POINT p) {
    var info = new MONITORINFO();
    info.cbSize = Marshal.SizeOf(info);
    GetMonitorInfo(MonitorFromPoint(p, MONITOR_DEFAULTTONEAREST), ref info);
    return info.rcMonitor;
  }

  /// `p` brought back onto the monitor of `from` (a point off the fenced monitor): the cursor slides along the border.
  static POINT ClampTo(POINT p, POINT from) {
    var r = MonitorOf(from);
    if (r.Right <= r.Left) return from;
    var q = new POINT();
    q.X = Math.Max(r.Left, Math.Min(p.X, r.Right - 1));
    q.Y = Math.Max(r.Top, Math.Min(p.Y, r.Bottom - 1));
    return q;
  }

  /// `p` (on no monitor) leaves `r` through a side the fenced monitor touches. Windows would then put the cursor on
  /// the fenced monitor ("Ease cursor movement between displays", on by default in Windows 11): with the XENEON EDGE
  /// narrower than the screen above it, a move down past its ends lands on it, and the cursor got stuck in the corner.
  bool TowardFence(POINT p, RECT r) {
    bool alongX = area.Left < r.Right && area.Right > r.Left, alongY = area.Top < r.Bottom && area.Bottom > r.Top;
    return (p.Y >= r.Bottom && area.Top == r.Bottom && alongX) || (p.Y < r.Top && area.Bottom == r.Top && alongX)
        || (p.X >= r.Right && area.Left == r.Right && alongY) || (p.X < r.Left && area.Right == r.Left && alongY);
  }

  /// Center of the main monitor: where the cursor goes when it is on the fenced one with nowhere known to go back to.
  static POINT MainCenter() {
    var info = new MONITORINFO();
    info.cbSize = Marshal.SizeOf(info);
    var p = new POINT();
    if (GetMonitorInfo(MonitorFromPoint(p, MONITOR_DEFAULTTONEAREST), ref info)) {
      p.X = (info.rcMonitor.Left + info.rcMonitor.Right) / 2;
      p.Y = (info.rcMonitor.Top + info.rcMonitor.Bottom) / 2;
    }
    return p;
  }

  IntPtr OnMouse(int code, IntPtr wParam, IntPtr lParam) {
    if (code >= 0 && hasArea && !Open) {
      var e = (MSLLHOOKSTRUCT)Marshal.PtrToStructure(lParam, typeof(MSLLHOOKSTRUCT));
      bool touch = ((ulong)e.dwExtraInfo & SIGNATURE_MASK) == TOUCH_OR_PEN;
      if (!touch) {
        if (!Inside(e.pt)) {
          if ((int)wParam == WM_MOUSEMOVE) {
            if (!OnSomeMonitor(e.pt)) {
              // Off every monitor: Windows moves it to a monitor of its choice, maybe the fenced one. Kept on the
              // cursor's own monitor instead when it heads toward the fenced one.
              POINT from;
              GetCursorPos(out from);
              if (!Inside(from) && TowardFence(e.pt, MonitorOf(from))) {
                var to = ClampTo(e.pt, from);
                SetCursorPos(to.X, to.Y);
                lastOutside = to; hasOutside = true;
                return (IntPtr)1;
              }
            } else { lastOutside = e.pt; hasOutside = true; }
          }
        } else {
          // A move onto the fenced monitor, or a click / wheel there (cursor left on it by a touch): swallowed.
          POINT from;
          GetCursorPos(out from);
          var to = !Inside(from) ? ClampTo(e.pt, from) : hasOutside ? lastOutside : MainCenter();
          if (!Inside(to)) SetCursorPos(to.X, to.Y);
          return (IntPtr)1;
        }
      }
    }
    return CallNextHookEx(IntPtr.Zero, code, wParam, lParam);
  }
}

public static class EdgeMonitor {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  struct DISPLAY_DEVICE {
    public int cb;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string DeviceName;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 128)] public string DeviceString;
    public int StateFlags;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 128)] public string DeviceID;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 128)] public string DeviceKey;
  }
  [DllImport("user32.dll", CharSet = CharSet.Unicode)]
  static extern bool EnumDisplayDevices(string device, int index, ref DISPLAY_DEVICE dd, int flags);

  /// The screen whose monitor is a XENEON EDGE (EDID id CRXED..), else the first 2560x720 screen.
  public static Screen Find() {
    foreach (var screen in Screen.AllScreens) {
      var dd = new DISPLAY_DEVICE();
      dd.cb = Marshal.SizeOf(dd);
      for (int i = 0; EnumDisplayDevices(screen.DeviceName, i, ref dd, 0); i++) {
        if ((dd.DeviceID ?? "").ToUpperInvariant().Contains("CRXED")) return screen;
        dd.cb = Marshal.SizeOf(dd);
      }
    }
    foreach (var screen in Screen.AllScreens)
      if (screen.Bounds.Width == 2560 && screen.Bounds.Height == 720) return screen;
    return null;
  }
}
