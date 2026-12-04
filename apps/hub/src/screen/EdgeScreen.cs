// Raidtech Edge Hub - the window that shows the interface on the XENEON EDGE, without iCUE.
// Compiled at start by screen.ps1 (Add-Type, .NET Framework + WebView2 WinForms).
//
// - Borderless, topmost, covers the whole XENEON EDGE; hidden while no XENEON EDGE is connected.
// - Never takes the focus when touched (WS_EX_NOACTIVATE, MA_NOACTIVATE, PA_NOACTIVATE): the game or app
//   on the main screen keeps it. Exception: while a text field of the page has the focus ("keyboard mode"),
//   the window becomes active so typing works, then gives the focus back to the previous window.
// - Talks to the hub through stdout (one line per event, "log ..." / "fatal ...").
using System;
using System.Drawing;
using System.Runtime.InteropServices;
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
  readonly Timer retry = new Timer();
  bool wanted = true, keyboard, ready;
  IntPtr previous = IntPtr.Zero;

  public Action<string> Send = delegate { };

  public EdgeScreenForm(string url, string dataDir) {
    this.url = url;
    this.dataDir = dataDir;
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
  }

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
    if (screen == null || !wanted) {
      if (Visible) { Hide(); Send(screen == null ? "log XENEON EDGE not found, window hidden" : "log window hidden"); }
      return;
    }
    if (Bounds != screen.Bounds) Bounds = screen.Bounds;
    if (!Visible) {
      Show();
      Send("log on " + screen.DeviceName + " " + screen.Bounds.Width + "x" + screen.Bounds.Height);
      if (!ready) Start();
    }
  }

  public void SetWanted(bool on) { wanted = on; Place(); }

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
