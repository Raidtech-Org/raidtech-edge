# Raidtech Edge Hub - the interface on the XENEON EDGE, in a WebView2 window (no iCUE needed).
# Started by the hub:  screen.ps1 -Url <page> -Data <WebView2 profile folder> -Journal <file>
#   screen.ps1 -Recover -Journal <file> : only gives back the window a killed hub left there (uninstaller), then exits
#   ... -After <pid>                    : the same once that process is gone. The helper starts it with the first window it
#                                         places: Windows kills the helper together with a hub that is killed
# Driven through stdin/stdout, one line per message:
#   hub    -> screen : {"blockMouse":true|false} (mouse kept off the XENEON EDGE, touch only),
#                      {"aside":true|false} (steps aside for another program's window, a strip stays),
#                      {"win":{"id":1,"op":"list|place|back|drop|say","window":"<id>","text":"..."}} (other programs' windows),
#                      {"visible":true|false}, {"reload":true} (these two are not sent by the hub today)
#   screen -> hub    : "log <text>", "fatal <text>", "swipe-back" (the strip was swiped: the window is back),
#                      "win {json}" (the answer to a "win" command, or something that happened to the window placed)
# Exits by itself when stdin closes (hub stopped). The window code is in EdgeScreen.cs, the other programs' windows
# in WindowPlacer.cs.
param([string]$Url, [string]$Data, [Parameter(Mandatory = $true)][string]$Journal, [switch]$Recover, [int]$After)

$ErrorActionPreference = "Stop"
$lib = Join-Path $PSScriptRoot "webview2"
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
if ($Recover) {
  Add-Type -Path (Join-Path $PSScriptRoot "WindowPlacer.cs") -ReferencedAssemblies "System.Windows.Forms", "System.Drawing"
  if ($After) { try { [System.Diagnostics.Process]::GetProcessById($After).WaitForExit() } catch { } }
  if (Test-Path -LiteralPath $Journal) { [void][WindowPlacer]::Recover($Journal) }
  return
}
Add-Type -Path (Join-Path $lib "Microsoft.Web.WebView2.Core.dll")
Add-Type -Path (Join-Path $lib "Microsoft.Web.WebView2.WinForms.dll")
[Microsoft.Web.WebView2.Core.CoreWebView2Environment]::SetLoaderDllFolderPath($lib)
Add-Type -Path (Join-Path $PSScriptRoot "EdgeScreen.cs"), (Join-Path $PSScriptRoot "WindowPlacer.cs") -ReferencedAssemblies @(
  "System.Windows.Forms", "System.Drawing",
  (Join-Path $lib "Microsoft.Web.WebView2.Core.dll"), (Join-Path $lib "Microsoft.Web.WebView2.WinForms.dll")
)
$ErrorActionPreference = "Continue"

function Send-Line([string]$line) {
  [Console]::Out.WriteLine($line)
  [Console]::Out.Flush()
}

$form = New-Object EdgeScreenForm $Url, $Data, $Journal
$form.GuardWith((Join-Path $PSScriptRoot "screen.ps1"))
$form.Send = [Action[string]] { param($line) Send-Line $line }

# Same stdin pattern as tray.ps1: a truly async StreamReader polled by a UI timer.
$stdin = New-Object System.IO.StreamReader ([Console]::OpenStandardInput(), (New-Object System.Text.UTF8Encoding $false))
$script:pending = $stdin.ReadLineAsync()
$timer = New-Object System.Windows.Forms.Timer
$timer.Interval = 150
$timer.add_Tick({
  while ($script:pending.IsCompleted) {
    $line = $script:pending.Result
    if ($null -eq $line) {
      $timer.Stop()
      $form.ReleaseWindows()
      [System.Windows.Forms.Application]::Exit()
      return
    }
    try {
      $msg = $line | ConvertFrom-Json
      if ($null -ne $msg.visible) { $form.SetWanted([bool]$msg.visible) }
      if ($null -ne $msg.blockMouse) { $form.SetBlockMouse([bool]$msg.blockMouse) }
      if ($null -ne $msg.aside) { $form.SetAside([bool]$msg.aside) }
      if ($null -ne $msg.win) { $form.WindowCommand([int]$msg.win.id, [string]$msg.win.op, [string]$msg.win.window, [string]$msg.win.text) }
      if ($msg.reload) { $form.Reload() }
    } catch { }
    $script:pending = $stdin.ReadLineAsync()
  }
})
$timer.Start()

# The form is never shown by Application.Run: Place() shows it only when a XENEON EDGE is connected.
$null = $form.Handle  # needed before Place(): display changes are marshalled to the UI thread with BeginInvoke
$form.Place()
[System.Windows.Forms.Application]::Run()
