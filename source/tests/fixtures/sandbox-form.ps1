# sandbox-form.ps1 -- a window we own, so live capture tests never point at the user's real apps.
# Prints one JSON line with the physical-pixel rects, then sits there until $DoneFile appears.
# Encoding rule (DM-011): UTF-8 BOM + CRLF + pure ASCII.
[CmdletBinding()]
param(
    [string]$DoneFile = '',
    [int]$TimeoutMs = 60000,
    [int]$Left = 320,
    [int]$Top = 260,
    [int]$Width = 640,
    [int]$Height = 420
)

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)

Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing

if (-not ('DeskMarkCap' -as [type])) {
    Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class DeskMarkCap {
    [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
}
'@
}
[void][DeskMarkCap]::SetProcessDPIAware()

# The panel is the "widget under the cursor": known colour at a known offset, so the test can check pixels.
$panelX = 60
$panelY = 40
$panelW = 120
$panelH = 80

$form = New-Object System.Windows.Forms.Form
$form.FormBorderStyle = 'None'
$form.StartPosition = 'Manual'
$form.Location = New-Object System.Drawing.Point($Left, $Top)
$form.Size = New-Object System.Drawing.Size($Width, $Height)
$form.BackColor = [System.Drawing.Color]::White
$form.TopMost = $true
$form.ShowInTaskbar = $false
$form.Text = 'DeskMark sandbox'

$panel = New-Object System.Windows.Forms.Panel
$panel.Location = New-Object System.Drawing.Point($panelX, $panelY)
$panel.Size = New-Object System.Drawing.Size($panelW, $panelH)
$panel.BackColor = [System.Drawing.Color]::FromArgb(0, 90, 200)
$form.Controls.Add($panel)

$label = New-Object System.Windows.Forms.Label
$label.AutoSize = $false
$label.Location = New-Object System.Drawing.Point(20, 200)
$label.Size = New-Object System.Drawing.Size(560, 60)
$label.Text = 'DESKMARK SANDBOX - capture fixture, nothing here is user data'
$label.ForeColor = [System.Drawing.Color]::Black
$form.Controls.Add($label)

[void]$form.Show()
[System.Windows.Forms.Application]::DoEvents()
Start-Sleep -Milliseconds 350
[System.Windows.Forms.Application]::DoEvents()

$b = $form.Bounds
$out = [ordered]@{
    handle = [long]$form.Handle
    panelHandle = [long]$panel.Handle
    window = [ordered]@{ x = [int]$b.X; y = [int]$b.Y; w = [int]$b.Width; h = [int]$b.Height }
    target = [ordered]@{ x = [int]($b.X + $panelX); y = [int]($b.Y + $panelY); w = $panelW; h = $panelH }
}
Write-Output ($out | ConvertTo-Json -Compress)

$sw = [System.Diagnostics.Stopwatch]::StartNew()
while ($sw.ElapsedMilliseconds -lt $TimeoutMs) {
    if ($DoneFile -and (Test-Path -LiteralPath $DoneFile)) { break }
    [System.Windows.Forms.Application]::DoEvents()
    Start-Sleep -Milliseconds 30
}
$form.Close()
[void]$form.Dispose()
