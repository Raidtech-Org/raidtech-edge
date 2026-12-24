# For run.ps1: places one window as the hub's helper would, says so with <journal>.ready, then waits to be killed.
param([Parameter(Mandatory = $true)][string]$Window, [Parameter(Mandatory = $true)][string]$Journal)
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
$src = Resolve-Path "$PSScriptRoot\..\..\apps\hub\src\screen"
Add-Type -Path "$src\WindowPlacer.cs" -ReferencedAssemblies System.Windows.Forms, System.Drawing
$cs = Get-Content "$src\EdgeScreen.cs" -Raw
Add-Type -ReferencedAssemblies System.Windows.Forms, System.Drawing -TypeDefinition ("using System; using System.Runtime.InteropServices; using System.Windows.Forms;`n" + $cs.Substring($cs.IndexOf('public static class EdgeMonitor')))
$p = New-Object WindowPlacer $Journal
$p.Start()
$p.SetEdge([EdgeMonitor]::Find().DeviceName, $false)
$p.Command(1, 'place', $Window, '')
Start-Sleep -Milliseconds 1500
Set-Content "$Journal.ready" 'placed'
Start-Sleep -Seconds 60
