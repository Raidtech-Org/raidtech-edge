# Raidtech Edge Hub - system tray icon.
# Driven by the hub through stdin/stdout, one JSON object per line:
#   hub  -> tray : {"labels":{...}} (again when the language changes), {"tooltip":"...","status":"...","online":true,"autostart":false,"screen":true,"lang":"en"}
#   tray -> hub  : a command name per line (edit-launcher, edit-discord, edit-spotify, open-folder, open-logs, toggle-autostart, toggle-screen, lang-en, lang-fr, quit)
# The tray exits by itself when stdin closes (hub stopped). ASCII only: labels come from the hub.

Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
[Console]::InputEncoding = [System.Text.Encoding]::UTF8
[System.Windows.Forms.Application]::EnableVisualStyles()

# The Raidtech Edge logo (logo.png, next to this script), with a status dot in the corner.
$logoFile = Join-Path $PSScriptRoot "logo.png"
$logo = $null
if (Test-Path $logoFile) { $logo = [System.Drawing.Image]::FromFile($logoFile) }

function New-HubIcon([bool]$online) {
  $bmp = New-Object System.Drawing.Bitmap 32, 32
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
  $g.Clear([System.Drawing.Color]::Transparent)
  if ($null -ne $logo) {
    $g.DrawImage($logo, 0, 0, 32, 32)
  } else {
    $accent = [System.Drawing.Color]::FromArgb(255, 124, 92, 255)
    $g.DrawRectangle((New-Object System.Drawing.Pen $accent, 2.5), 6, 11, 20, 10)
  }
  if ($online) { $dot = [System.Drawing.Color]::FromArgb(255, 34, 197, 94) } else { $dot = [System.Drawing.Color]::FromArgb(255, 148, 163, 184) }
  $g.FillEllipse((New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(255, 11, 13, 18))), 19, 19, 13, 13)
  $g.FillEllipse((New-Object System.Drawing.SolidBrush $dot), 21, 21, 9, 9)
  $g.Dispose()
  return [System.Drawing.Icon]::FromHandle($bmp.GetHicon())
}

function Send-Command([string]$name) {
  [Console]::Out.WriteLine($name)
  [Console]::Out.Flush()
}

$icons = @{ $true = (New-HubIcon $true); $false = (New-HubIcon $false) }

$tray = New-Object System.Windows.Forms.NotifyIcon
$tray.Icon = $icons[$false]
$tray.Text = "Raidtech Edge Hub"

$menu = New-Object System.Windows.Forms.ContextMenuStrip
$statusItem = New-Object System.Windows.Forms.ToolStripMenuItem "Raidtech Edge Hub"
$statusItem.Enabled = $false
$editItem = New-Object System.Windows.Forms.ToolStripMenuItem "Edit apps"
$editItem.add_Click({ Send-Command "edit-launcher" })
$discordItem = New-Object System.Windows.Forms.ToolStripMenuItem "Discord settings"
$discordItem.add_Click({ Send-Command "edit-discord" })
$spotifyItem = New-Object System.Windows.Forms.ToolStripMenuItem "Spotify settings"
$spotifyItem.add_Click({ Send-Command "edit-spotify" })
$folderItem = New-Object System.Windows.Forms.ToolStripMenuItem "Open folder"
$folderItem.add_Click({ Send-Command "open-folder" })
$logsItem = New-Object System.Windows.Forms.ToolStripMenuItem "Logs"
$logsItem.add_Click({ Send-Command "open-logs" })
$autoItem = New-Object System.Windows.Forms.ToolStripMenuItem "Start with Windows"
$autoItem.add_Click({ Send-Command "toggle-autostart" })
$screenItem = New-Object System.Windows.Forms.ToolStripMenuItem "Show on the Xeneon"
$screenItem.add_Click({ Send-Command "toggle-screen" })
$langItem = New-Object System.Windows.Forms.ToolStripMenuItem "Language"
$langEn = New-Object System.Windows.Forms.ToolStripMenuItem "English"
$langEn.add_Click({ Send-Command "lang-en" })
$langFr = New-Object System.Windows.Forms.ToolStripMenuItem "French"
$langFr.add_Click({ Send-Command "lang-fr" })
[void]$langItem.DropDownItems.Add($langEn)
[void]$langItem.DropDownItems.Add($langFr)
$quitItem = New-Object System.Windows.Forms.ToolStripMenuItem "Quit"
$quitItem.add_Click({ Send-Command "quit" })

[void]$menu.Items.Add($statusItem)
[void]$menu.Items.Add((New-Object System.Windows.Forms.ToolStripSeparator))
[void]$menu.Items.Add($editItem)
[void]$menu.Items.Add($discordItem)
[void]$menu.Items.Add($spotifyItem)
[void]$menu.Items.Add($folderItem)
[void]$menu.Items.Add($logsItem)
[void]$menu.Items.Add((New-Object System.Windows.Forms.ToolStripSeparator))
[void]$menu.Items.Add($screenItem)
[void]$menu.Items.Add($autoItem)
[void]$menu.Items.Add($langItem)
[void]$menu.Items.Add($quitItem)

$tray.ContextMenuStrip = $menu
$tray.add_DoubleClick({ Send-Command "edit-launcher" })
$tray.Visible = $true

function Update-Tray($msg) {
  if ($msg.labels) {
    $editItem.Text = $msg.labels.edit
    $discordItem.Text = $msg.labels.discord
    $spotifyItem.Text = $msg.labels.spotify
    $folderItem.Text = $msg.labels.folder
    $logsItem.Text = $msg.labels.logs
    $autoItem.Text = $msg.labels.autostart
    $screenItem.Text = $msg.labels.screen
    $langItem.Text = $msg.labels.language
    $langEn.Text = $msg.labels.langEn
    $langFr.Text = $msg.labels.langFr
    $quitItem.Text = $msg.labels.quit
  }
  if ($null -ne $msg.status) { $statusItem.Text = $msg.status }
  if ($null -ne $msg.tooltip) {
    # NotifyIcon.Text is limited to 63 characters.
    $t = [string]$msg.tooltip
    if ($t.Length -gt 63) { $t = $t.Substring(0, 63) }
    $tray.Text = $t
  }
  if ($null -ne $msg.online) { $tray.Icon = $icons[[bool]$msg.online] }
  if ($null -ne $msg.autostart) { $autoItem.Checked = [bool]$msg.autostart }
  if ($null -ne $msg.screen) { $screenItem.Checked = [bool]$msg.screen }
  if ($null -ne $msg.lang) {
    $langEn.Checked = ($msg.lang -eq "en")
    $langFr.Checked = ($msg.lang -eq "fr")
  }
  if ($msg.balloon) { $tray.ShowBalloonTip(6000, [string]$msg.balloon.title, [string]$msg.balloon.text, [System.Windows.Forms.ToolTipIcon]::Info) }
}

# Not [Console]::In.ReadLineAsync(): on Windows PowerShell it is synchronous and would freeze
# the UI thread (no menu) until the hub sends its next line. A StreamReader reads truly async.
$stdin = New-Object System.IO.StreamReader ([Console]::OpenStandardInput(), (New-Object System.Text.UTF8Encoding $false))
$script:pending = $stdin.ReadLineAsync()
$timer = New-Object System.Windows.Forms.Timer
$timer.Interval = 150
$timer.add_Tick({
  while ($script:pending.IsCompleted) {
    $line = $script:pending.Result
    if ($null -eq $line) {
      # stdin closed: the hub is gone.
      $timer.Stop()
      $tray.Visible = $false
      $tray.Dispose()
      [System.Windows.Forms.Application]::Exit()
      return
    }
    try { Update-Tray ($line | ConvertFrom-Json) } catch { }
    $script:pending = $stdin.ReadLineAsync()
  }
})
$timer.Start()

[System.Windows.Forms.Application]::Run()
