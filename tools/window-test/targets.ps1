# One made-up window for run.ps1, in a process of its own, until it is closed:
#   gl       an OpenGL window, as a game draws itself
#   dialog   a small dialog of a fixed size, no sizing border
#   limited  a window that refuses to go over 1600 x 900
#   plain    an ordinary window with a menu; told to by a message, says that it starts or stops being moved (WM_APP + 1, + 2)
param([Parameter(Mandatory = $true)][string]$What, [int]$X = 300, [int]$Y = 200)
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
if ($What -eq 'gl') {
  Add-Type -ReferencedAssemblies System.Windows.Forms, System.Drawing -TypeDefinition @"
using System; using System.Drawing; using System.Runtime.InteropServices; using System.Windows.Forms;
public class GlForm : Form {
  [StructLayout(LayoutKind.Sequential)] struct PFD { public short size, version; public int flags; public byte type, color, r, rs, g, gs, b, bs, a, as_, ac, ar, ag, ab, aa, depth, stencil, aux, layer, res; public int x, y, z; }
  [DllImport("gdi32.dll")] static extern int ChoosePixelFormat(IntPtr dc, ref PFD p);
  [DllImport("gdi32.dll")] static extern bool SetPixelFormat(IntPtr dc, int f, ref PFD p);
  [DllImport("gdi32.dll")] static extern bool SwapBuffers(IntPtr dc);
  [DllImport("user32.dll")] static extern IntPtr GetDC(IntPtr h);
  [DllImport("opengl32.dll")] static extern IntPtr wglCreateContext(IntPtr dc);
  [DllImport("opengl32.dll")] static extern bool wglMakeCurrent(IntPtr dc, IntPtr rc);
  [DllImport("opengl32.dll")] static extern void glClearColor(float r, float g, float b, float a);
  [DllImport("opengl32.dll")] static extern void glClear(int m);
  [DllImport("opengl32.dll")] static extern void glViewport(int x, int y, int w, int h);
  [DllImport("opengl32.dll")] static extern void glBegin(int m);
  [DllImport("opengl32.dll")] static extern void glEnd();
  [DllImport("opengl32.dll")] static extern void glVertex2f(float x, float y);
  [DllImport("opengl32.dll")] static extern void glColor3f(float r, float g, float b);
  IntPtr dc;
  public GlForm() { ClientSize = new Size(1280, 720); SetStyle(ControlStyles.Opaque | ControlStyles.UserPaint | ControlStyles.AllPaintingInWmPaint, true); }
  protected override CreateParams CreateParams { get { var c = base.CreateParams; c.ClassStyle |= 0x20; return c; } }
  protected override void OnHandleCreated(EventArgs e) {
    base.OnHandleCreated(e);
    dc = GetDC(Handle);
    var p = new PFD { size = 40, version = 1, flags = 0x25, color = 32, depth = 24 };
    SetPixelFormat(dc, ChoosePixelFormat(dc, ref p), ref p);
    wglMakeCurrent(dc, wglCreateContext(dc));
    var t = new Timer { Interval = 33 };
    t.Tick += (s, a) => Draw();
    t.Start();
  }
  void Draw() {
    glViewport(0, 0, ClientSize.Width, ClientSize.Height);
    glClearColor(.1f, .3f, .5f, 1); glClear(0x4000);
    glBegin(4); glColor3f(1, .5f, 0); glVertex2f(-1, -1); glVertex2f(1, -1); glVertex2f(0, 1); glEnd();
    SwapBuffers(dc);
  }
}
"@
  $f = New-Object GlForm
} else {
  Add-Type -ReferencedAssemblies System.Windows.Forms, System.Drawing -TypeDefinition @"
using System; using System.Runtime.InteropServices; using System.Windows.Forms;
public class TestForm : Form {
  [DllImport("user32.dll")] static extern void NotifyWinEvent(uint ev, IntPtr h, int obj, int child);
  protected override void WndProc(ref Message m) {
    // What Windows says when the user takes a window by its title bar, then lets go (EVENT_SYSTEM_MOVESIZESTART, END).
    if (m.Msg == 0x8001 || m.Msg == 0x8002) { NotifyWinEvent(m.Msg == 0x8001 ? 0xAu : 0xBu, Handle, 0, 0); m.Result = (IntPtr)1; return; }
    base.WndProc(ref m);
  }
}
"@
  $f = New-Object TestForm -Property @{ ClientSize = '900,560'; BackColor = 'SteelBlue' }
  $f.Controls.Add((New-Object System.Windows.Forms.Button -Property @{ Text = 'OK'; Dock = 'Bottom'; Height = 40 }))
  if ($What -eq 'dialog') { $f.FormBorderStyle = 'FixedDialog'; $f.MaximizeBox = $false; $f.ClientSize = '420,300' }
  if ($What -eq 'limited') { $f.MaximumSize = '1600,900' }
  if ($What -eq 'plain') { $m = New-Object System.Windows.Forms.MainMenu; [void]$m.MenuItems.Add('File'); $f.Menu = $m }
}
$f.Text = "Window test: $What"
$f.StartPosition = 'Manual'
$f.Location = New-Object System.Drawing.Point $X, $Y
# Started hidden (no console): Windows hides the first window shown too, so it is shown twice.
$f.Show(); $f.Hide()
[System.Windows.Forms.Application]::Run($f)
