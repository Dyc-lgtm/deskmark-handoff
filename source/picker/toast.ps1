# toast.ps1 -- the "saved into the box" confirmation: a small opaque card in the corner that removes itself.
# It must never take focus (the user may already be typing in another app), so it rides on
# WS_EX_NOACTIVATE|WS_EX_TOOLWINDOW instead of ShowDialog, and it is bounded by -Ms: a toast that outlives
# its own message is a second window the user has to hunt down and close.
# Encoding rule (DM-011): UTF-8 BOM + CRLF + pure ASCII. The Chinese line arrives as -Text.
[CmdletBinding()]
param(
    [string]$Text = '',
    [int]$Ms = 2000,
    [string]$OutFile = ''
)

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)

Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
. (Join-Path $PSScriptRoot 'lib\ps-win.ps1')
Initialize-DeskMarkWin

$body = [string]$Text
if (-not $body) { $body = 'done' }
$hold = [int]$Ms
if ($hold -le 0) { $hold = 2000 }

$wa = Get-DeskMarkWorkAreaAt ([int](([System.Windows.Forms.SystemInformation]::VirtualScreen.X) + [Math]::Max(1, [System.Windows.Forms.SystemInformation]::VirtualScreen.Width / 2))) ([int](([System.Windows.Forms.SystemInformation]::VirtualScreen.Y) + [Math]::Max(1, [System.Windows.Forms.SystemInformation]::VirtualScreen.Height / 2)))
$seed = Get-DeskMarkScaleAt ([int]($wa.x + [int]($wa.w / 2))) ([int]($wa.y + [int]($wa.h / 2)))
$scale = [double]$seed.scale
$font = New-Object System.Drawing.Font('Segoe UI', [single]12, [System.Drawing.FontStyle]::Bold)
$meas = [System.Windows.Forms.TextRenderer]::MeasureText($body, $font)
$w = [int]$meas.Width + [int](44 * $scale)
$h = [int]$meas.Height + [int](26 * $scale)
if ($w -gt ([int]$wa.w - 40)) { $w = [int]$wa.w - 40 }

$f = New-Object System.Windows.Forms.Form
$f.FormBorderStyle = 'None'
$f.MaximizeBox = $false
$f.MinimizeBox = $false
$f.ShowInTaskbar = $false
$f.ShowIcon = $false
$f.TopMost = $true
$f.StartPosition = [System.Windows.Forms.FormStartPosition]::Manual
$f.BackColor = [System.Drawing.Color]::FromArgb(24, 26, 34)
$f.KeyPreview = $false
$f.Text = 'DeskMark toast'
$f.AutoScaleMode = [System.Windows.Forms.AutoScaleMode]::None
$px = [int]($wa.x + $wa.w - $w - 24)
$py = [int]($wa.y + $wa.h - $h - 24)
$size = New-Object System.Drawing.Size($w, $h)
$loc = New-Object System.Drawing.Point($px, $py)
$f.Size = $size
$f.Location = $loc

$pen = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(255, 210, 70, 70), 2)
$flags = [System.Windows.Forms.TextFormatFlags]::Left -bor [System.Windows.Forms.TextFormatFlags]::VerticalCenter -bor [System.Windows.Forms.TextFormatFlags]::SingleLine
$f.Add_Paint([System.Windows.Forms.PaintEventHandler] {
        param($s, $e)
        # Opaque card, ink at full contrast: painting a confirmation onto a dimmed layer is what made the
        # 12-27 hint unreadable, and a toast the user cannot read is worse than no toast.
        $r = New-Object System.Drawing.Rectangle(1, 1, ([int]$f.Width - 3), ([int]$f.Height - 3))
        $e.Graphics.DrawRectangle($pen, $r)
        $tr = New-Object System.Drawing.Rectangle([int](16 * $scale), 0, ([int]$f.Width - [int](32 * $scale)), [int]$f.Height)
        [System.Windows.Forms.TextRenderer]::DrawText($e.Graphics, $body, $font, [System.Drawing.Color]::White, $tr, $flags)
    })

$script:hwndValue = [long]0
$script:shown = $false
$script:quieted = [long]0
$timer = New-Object System.Windows.Forms.Timer
$timer.Interval = [Math]::Max(300, $hold)
$timer.Add_Tick({
        $timer.Stop()
        $f.Close()
    })
$f.Add_Shown({
        $script:hwndValue = [long]$f.Handle
        $null = Show-DeskMarkWindow ([long]$script:hwndValue)
        # Quiet AFTER the window exists: ex-style is read from the live handle, and setting it before CreateHandle
        # lands on a handle that is thrown away.
        $script:quieted = [long](Set-DeskMarkQuiet ([long]$script:hwndValue))
        $script:shown = [bool]$f.Visible
        $timer.Start()
    })
$f.Add_KeyDown({
        param($s, $e)
        if ($e.KeyCode -eq [System.Windows.Forms.Keys]::Escape) { $timer.Stop(); $f.Close() }
    })

$sw = [System.Diagnostics.Stopwatch]::StartNew()
[System.Windows.Forms.Application]::Run($f)
$sw.Stop()
$timer.Dispose()
try { $pen.Dispose() } catch { }
try { $f.Dispose() } catch { }

$out = [ordered]@{
    toast = 'deskmark.toast/1'
    ok = $true
    shown = [bool]$script:shown
    quiet = ([int]($script:quieted -band 0x08000080) -eq 0x08000080)
    text = [string]$body
    ms = [int]$hold
    tookMs = [int]$sw.ElapsedMilliseconds
    hwnd = [string]$script:hwndValue
    rect = [ordered]@{ x = [int]$px; y = [int]$py; w = [int]$w; h = [int]$h }
    scale = [double]([Math]::Round($scale, 3))
    scaleVia = [string]$seed.via
}
$json = Write-DeskMarkJson -OutPath $OutFile -Body $out
Write-Output $json
exit 0
