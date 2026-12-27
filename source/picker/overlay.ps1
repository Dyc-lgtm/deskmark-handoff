# overlay.ps1 -- the pick layer: dim the screen, click one point or drag a rectangle, freeze that frame,
# then emit one JSON line.
# Why a real window instead of "read the mouse position when the CLI starts" (M3): the user cannot enclose
# what he cannot see. A blind rectangle is not something to sign off on, and it hides every failure.
# Phases this script owns: IDLE -> SELECTING only. The FROZEN frame is painted by picker/annotate.ps1 from
# the PNG grabbed here, because a live probe must run in between (uia-probe hit-tests the real desktop, and
# a top-most layer on screen would be the thing it finds -- same family of trap as F-004).
# Safety rails: a Timer forces an exit at -MaxMs, Esc cancels, no keyboard hook, no global input injection.
# Encoding rule (DM-011): UTF-8 BOM + CRLF + pure ASCII.
[CmdletBinding()]
param(
    [int]$MaxMs = 20000,
    [int]$AutoCancelMs = 0,
    [string]$OutFile = '',
    [string]$Hint = '',
    [string]$FrozenPng = '',
    [switch]$SelfTest = $false,
    [int]$SelfX1 = -1,
    [int]$SelfY1 = -1,
    [int]$SelfX2 = -1,
    [int]$SelfY2 = -1
)

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)

Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
. (Join-Path $PSScriptRoot 'lib\ps-win.ps1')
Initialize-DeskMarkWin

$vs = [System.Windows.Forms.SystemInformation]::VirtualScreen
$script:cover = [ordered]@{ x = [int]$vs.X; y = [int]$vs.Y; w = [int]$vs.Width; h = [int]$vs.Height }
$seedScale = Get-DeskMarkScaleAt ([int]($vs.X + [Math]::Max(1, [int]($vs.Width / 2)))) ([int]($vs.Y + [Math]::Max(1, [int]($vs.Height / 2))))
$script:scale = $seedScale.scale
$script:scaleVia = $seedScale.via

$form = New-Object System.Windows.Forms.Form
$form.FormBorderStyle = 'None'
$form.MaximizeBox = $false
$form.MinimizeBox = $false
$form.ShowInTaskbar = $false
$form.ShowIcon = $false
$form.TopMost = $true
$form.BackColor = [System.Drawing.Color]::Black
$form.Opacity = 0.32
$form.Cursor = [System.Windows.Forms.Cursors]::Cross
$form.Text = 'DeskMark pick layer'
$form.KeyPreview = $true
# Without StartPosition=Manual the shell re-places the form at show time and Bounds is ignored:
# the "full screen" dim silently becomes a 513x260 box (live 12-27: layer rect read back as 513x260).
$form.StartPosition = [System.Windows.Forms.FormStartPosition]::Manual
$form.Bounds = $vs
$script:hwndValue = [long]0

# The pick layer is ONE 32%-opacity window, so anything painted on it is multiplied before it reaches the
# eye: the dim measures x0.68 of the desktop plus 0.32 of black (panel rgb 0,90,200 -> 0,61,136), which caps
# white ink at ~82-133 -- unreadable. The hint therefore rides in its own opaque window, made click-through
# so a drag starting on the chip still lands on the layer underneath (measured 12-27: 672x47 chip, 908
# full-white glyph pixels, 28725 dark-plate pixels). The rubber-band rectangle is still on the dim layer,
# and the readable frame lives in annotate.ps1's opaque freeze frame (OQ-01).
$script:chip = $null
$script:chipHwnd = [long]0
$script:chipVisible = $false
if ($Hint) {
    $chip = New-Object System.Windows.Forms.Form
    $chip.FormBorderStyle = 'None'
    $chip.MaximizeBox = $false
    $chip.MinimizeBox = $false
    $chip.ShowInTaskbar = $false
    $chip.ShowIcon = $false
    $chip.TopMost = $true
    $chip.StartPosition = [System.Windows.Forms.FormStartPosition]::Manual
    $chip.BackColor = [System.Drawing.Color]::FromArgb(28, 30, 38)
    $chip.Text = 'DeskMark pick hint'
    $chip.KeyPreview = $false
    $chipFont = New-Object System.Drawing.Font($form.Font.FontFamily, [single]11)
    $size = [System.Windows.Forms.TextRenderer]::MeasureText($Hint, $chipFont)
    $chipW = [int]$size.Width + 30
    $chipH = [int]$size.Height + 18
    # New-Object Type(a, b) does not bind expressions in 5.1 (same rule as the POINT structs in ps-win.ps1):
    # the argument list turns into an array and the cast dies with op_Addition (live 12-27).
    $labW = [int]$size.Width + 4
    $labH = [int]$size.Height + 2
    $chip.Size = New-Object System.Drawing.Size($chipW, $chipH)
    $label = New-Object System.Windows.Forms.Label
    $label.AutoSize = $false
    $label.Location = New-Object System.Drawing.Point(15, 9)
    $label.Size = New-Object System.Drawing.Size($labW, $labH)
    $label.ForeColor = [System.Drawing.Color]::White
    $label.BackColor = [System.Drawing.Color]::Transparent
    $label.Font = $chipFont
    $label.Text = $Hint
    [void]$chip.Controls.Add($label)
    $script:chip = $chip
    $script:chipBox = [ordered]@{ w = $chipW; h = $chipH }
}

$script:down = $null
$script:cur = $null
$script:result = $null
$script:cancelled = $false
$script:frozen = [ordered]@{ ok = $false; w = 0; h = 0; via = 'not-requested'; reason = '' }

function New-Pt([int]$x, [int]$y) {
    $p = New-Object System.Drawing.Point
    $p.X = $x
    $p.Y = $y
    return $p
}

function Get-ScreenX($p) {
    $r = $form.RectangleToScreen((New-Object System.Drawing.Rectangle([int]$p.X, [int]$p.Y, 1, 1)))
    return [int]$r.X
}

function Get-ScreenY($p) {
    $r = $form.RectangleToScreen((New-Object System.Drawing.Rectangle([int]$p.X, [int]$p.Y, 1, 1)))
    return [int]$r.Y
}

# Self-test coordinates are screen pixels; the layer covers the virtual screen from $vs.X/$vs.Y,
# so posted client coordinates must be offset back. Defaults land mid-screen for a quick manual poke.
if ($SelfX1 -lt 0) { $SelfX1 = [int]($vs.X + 120) }
if ($SelfY1 -lt 0) { $SelfY1 = [int]($vs.Y + 80) }
if ($SelfX2 -lt 0) { $SelfX2 = [int]($vs.X + 340) }
if ($SelfY2 -lt 0) { $SelfY2 = [int]($vs.Y + 260) }
function New-ScreenToClient([int]$x, [int]$y) {
    return New-Pt ([int]($x - [int]$vs.X)) ([int]($y - [int]$vs.Y))
}

function Build-Rect($a, $b) {
    $ax = Get-ScreenX $a
    $ay = Get-ScreenY $a
    $bx = Get-ScreenX $b
    $by = Get-ScreenY $b
    $x = [Math]::Min($ax, $bx)
    $y = [Math]::Min($ay, $by)
    $right = [Math]::Max($ax, $bx) + 1
    $bottom = [Math]::Max($ay, $by) + 1
    return [ordered]@{ x = [int]$x; y = [int]$y; w = [int]($right - $x); h = [int]($bottom - $y) }
}

# Grab happens at mouse-up, not at show time: the frame the user freezes is the one he released the button
# on. The layer hides for one frame so the PNG is the real desktop, not our own dim.
function Grab-FrozenFrame([int]$centerX, [int]$centerY) {
    if (-not $FrozenPng) { return }
    $meta = Save-DeskMarkScreenPng -OutPath $FrozenPng -HideHwnd ([long]$script:hwndValue)
    $script:frozen = $meta
    $s = Get-DeskMarkScaleAt $centerX $centerY
    $script:scale = $s.scale
    $script:scaleVia = $s.via
}

$form.Add_MouseDown([System.Windows.Forms.MouseEventHandler] {
        param($s, $e)
        if ($e.Button -ne [System.Windows.Forms.MouseButtons]::Left) { return }
        $script:down = New-Pt ([int]$e.X) ([int]$e.Y)
        $script:cur = $script:down
        $form.Invalidate()
    })
$form.Add_MouseMove([System.Windows.Forms.MouseEventHandler] {
        param($s, $e)
        if ($null -eq $script:down) { return }
        $script:cur = New-Pt ([int]$e.X) ([int]$e.Y)
        $form.Invalidate()
    })
$form.Add_MouseUp([System.Windows.Forms.MouseEventHandler] {
        param($s, $e)
        if ($null -eq $script:down) { return }
        $end = New-Pt ([int]$e.X) ([int]$e.Y)
        $sx = Get-ScreenX $script:down
        $sy = Get-ScreenY $script:down
        $ex = Get-ScreenX $end
        $ey = Get-ScreenY $end
        # 6px is the line between "I meant a point" and "I meant a box"; below it a jittery click stays a point.
        $moved = ([Math]::Abs($ex - $sx) -ge 6) -or ([Math]::Abs($ey - $sy) -ge 6)
        if ($moved) {
            $box = Build-Rect $script:down $end
            $script:result = [ordered]@{ mode = 'region'; rect = $box }
            Grab-FrozenFrame ([int]($box.x + [Math]::Floor($box.w / 2))) ([int]($box.y + [Math]::Floor($box.h / 2)))
        } else {
            $script:result = [ordered]@{ mode = 'point'; point = [ordered]@{ x = [int]$sx; y = [int]$sy } }
            Grab-FrozenFrame ([int]$sx) ([int]$sy)
        }
        $form.Close()
    })
$form.Add_KeyDown([System.Windows.Forms.KeyEventHandler] {
        param($s, $e)
        if ($e.KeyCode -eq [System.Windows.Forms.Keys]::Escape) {
            $script:cancelled = $true
            $form.Close()
        }
    })
$form.Add_Paint([System.Windows.Forms.PaintEventHandler] {
        param($s, $e)
        $g = $e.Graphics
        if ($null -eq $script:down -or $null -eq $script:cur) { return }
        $x = [Math]::Min((Get-ScreenX $script:down), (Get-ScreenX $script:cur)) - $vs.X
        $y = [Math]::Min((Get-ScreenY $script:down), (Get-ScreenY $script:cur)) - $vs.Y
        $w = [Math]::Abs((Get-ScreenX $script:down) - (Get-ScreenX $script:cur))
        $h = [Math]::Abs((Get-ScreenY $script:down) - (Get-ScreenY $script:cur))
        if ($w -lt 1) { $w = 1 }
        if ($h -lt 1) { $h = 1 }
        $pen = New-Object System.Drawing.Pen([System.Drawing.Color]::Red, 2)
        try { $g.DrawRectangle($pen, [int]$x, [int]$y, [int]$w, [int]$h) } finally { $pen.Dispose() }
    })
$form.Add_Shown({
        # Report what we REALLY cover, read back from the live window after the shell had its say.
        $script:hwndValue = [long]$form.Handle
        $null = Show-DeskMarkWindow ([long]$script:hwndValue)
        $form.Bounds = $vs
        $b = $form.Bounds
        $script:cover = [ordered]@{ x = [int]$b.X; y = [int]$b.Y; w = [int]$b.Width; h = [int]$b.Height }
        # Owner = the layer, so the chip can never fall behind it when the layer is re-activated by a click.
        if ($script:chip) {
            $cx = [int]($vs.X + ($vs.Width - $script:chipBox.w) / 2)
            $cy = [int]($vs.Y + 44)
            $script:chip.Location = New-Object System.Drawing.Point($cx, $cy)
            [void]$script:chip.Show($form)
            $script:chipHwnd = [long]$script:chip.Handle
            $null = Set-DeskMarkClickThrough ([long]$script:chipHwnd)
            $script:chipVisible = [bool]$script:chip.Visible
        }
        if ($SelfTest) {
            # Self-test: post mouse messages to OUR OWN window handle. Nothing goes through the OS input
            # queue, so the user's real mouse and keyboard keep working and we never drive his apps.
            $h = [System.IntPtr]$script:hwndValue
            $c1 = New-ScreenToClient $SelfX1 $SelfY1
            $c2 = New-ScreenToClient $SelfX2 $SelfY2
            $a = ([int]$c1.X -bor ([int]$c1.Y -shl 16))
            $bb = ([int]$c2.X -bor ([int]$c2.Y -shl 16))
            [void][DeskMarkWin]::PostMessage($h, 0x0201, [System.IntPtr]0x0001, [System.IntPtr]$a)
            [void][DeskMarkWin]::PostMessage($h, 0x0200, [System.IntPtr]0x0001, [System.IntPtr]$bb)
            [void][DeskMarkWin]::PostMessage($h, 0x0202, [System.IntPtr]0x0000, [System.IntPtr]$bb)
        }
    })

$timer = New-Object System.Windows.Forms.Timer
# The layer must never outlive its welcome: hard exit at -MaxMs, and -AutoCancelMs (test-only) shortens it.
# This budget covers SELECTING only -- once a frame is frozen, annotate.ps1 owns the clock and waits.
$budget = $MaxMs
if ($AutoCancelMs -gt 0 -and $AutoCancelMs -lt $budget) { $budget = $AutoCancelMs }
$timer.Interval = [Math]::Max(200, [int]$budget)
$timer.Add_Tick({
        $script:cancelled = $true
        $timer.Stop()
        $form.Close()
    })
$timer.Start()

$sw = [System.Diagnostics.Stopwatch]::StartNew()
try {
    [void]$form.ShowDialog()
} finally {
    $timer.Dispose()
    try {
        if ($script:chip) { $script:chip.Close() }
    } catch { }
    try {
        $form.Dispose()
    } catch { }
}

function Emit($obj) {
    $json = Write-DeskMarkJson -OutPath $OutFile -Body $obj
    Write-Output $json
}

if ($script:cancelled -or $null -eq $script:result) {
    Emit ([ordered]@{
            overlay = 'deskmark.overlay/1'
            ok = $false
            phase = 'cancelled'
            cancelled = [bool]$script:cancelled
            reason = 'no-selection (Esc or timeout)'
            tookMs = [int]$sw.ElapsedMilliseconds
            hwnd = [string]$hwndValue
            screen = $script:cover
            scale = [double]([Math]::Round($script:scale, 3))
            scaleVia = [string]$script:scaleVia
            hint = [string]$Hint
            hintHwnd = [string]$script:chipHwnd
            hintShown = [bool]$script:chipVisible
            frozenPng = [string]$FrozenPng
            frozenOk = [bool]$script:frozen.ok
            frozenW = [int]$script:frozen.w
            frozenH = [int]$script:frozen.h
            frozenVia = [string]$script:frozen.via
            frozenReason = [string]$script:frozen.reason
        })
    exit 3
}

$out = [ordered]@{
    overlay = 'deskmark.overlay/1'
    ok = $true
    phase = 'selected'
    mode = $script:result.mode
    tookMs = [int]$sw.ElapsedMilliseconds
    hwnd = [string]$hwndValue
    screen = $script:cover
    scale = [double]([Math]::Round($script:scale, 3))
    scaleVia = [string]$script:scaleVia
    hint = [string]$Hint
    hintHwnd = [string]$script:chipHwnd
    hintShown = [bool]$script:chipVisible
    frozenPng = [string]$FrozenPng
    frozenOk = [bool]$script:frozen.ok
    frozenW = [int]$script:frozen.w
    frozenH = [int]$script:frozen.h
    frozenVia = [string]$script:frozen.via
    frozenReason = [string]$script:frozen.reason
}
if ($script:result.rect) { $out.rect = $script:result.rect }
if ($script:result.point) { $out.point = $script:result.point }
Emit $out
exit 0
