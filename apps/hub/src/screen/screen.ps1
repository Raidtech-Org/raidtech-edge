# Raidtech Edge Hub - the interface on the XENEON EDGE, in a WebView2 window (no iCUE needed).
# Started by the hub:  screen.ps1 -Url <page> -Data <WebView2 profile folder>
# Driven through stdin/stdout, one line per message:
#   hub    -> screen : {"blockMouse":true|false} (mouse kept off the XENEON EDGE, touch only),
#                      {"aside":true|false} (steps aside for another program's window, a strip stays),
#                      {"visible":true|false}, {"reload":true} (these two are not sent by the hub today)
#   screen -> hub    : "log <text>", "fatal <text>", "swipe-back" (the strip was swiped: the window is back)
# Exits by itself when stdin closes (hub stopped). The window code is in EdgeScreen.cs.
param([Parameter(Mandatory = $true)][string]$Url, [Parameter(Mandatory = $true)][string]$Data)

$ErrorActionPreference = "Stop"
$lib = Join-Path $PSScriptRoot "webview2"
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
Add-Type -Path (Join-Path $lib "Microsoft.Web.WebView2.Core.dll")
Add-Type -Path (Join-Path $lib "Microsoft.Web.WebView2.WinForms.dll")
[Microsoft.Web.WebView2.Core.CoreWebView2Environment]::SetLoaderDllFolderPath($lib)
Add-Type -Path (Join-Path $PSScriptRoot "EdgeScreen.cs") -ReferencedAssemblies @(
  "System.Windows.Forms", "System.Drawing",
  (Join-Path $lib "Microsoft.Web.WebView2.Core.dll"), (Join-Path $lib "Microsoft.Web.WebView2.WinForms.dll")
)
$ErrorActionPreference = "Continue"

function Send-Line([string]$line) {
  [Console]::Out.WriteLine($line)
  [Console]::Out.Flush()
}

$form = New-Object EdgeScreenForm $Url, $Data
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
      [System.Windows.Forms.Application]::Exit()
      return
    }
    try {
      $msg = $line | ConvertFrom-Json
      if ($null -ne $msg.visible) { $form.SetWanted([bool]$msg.visible) }
      if ($null -ne $msg.blockMouse) { $form.SetBlockMouse([bool]$msg.blockMouse) }
      if ($null -ne $msg.aside) { $form.SetAside([bool]$msg.aside) }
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
