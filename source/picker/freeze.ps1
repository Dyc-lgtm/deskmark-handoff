# freeze.ps1 -- the FROZEN phase: paint the grabbed frame at full contrast, let the user fix the box, and take
# the note in the same window. Emits one JSON line. Owns FROZEN only: the dim pick layer before it is
# overlay.ps1; the save and the toast after it are flow.cjs.
# Why one window instead of a second "annotation form": ShowDialog disables every other window on this thread,
# and a second top-most form fighting for focus is how a Chinese IME loses its candidate window. As a panel
# inside an opaque, activated window the ink is not multiplied by any layer opacity (that is what washed the
# 12-27 hint out), typing works, and "the card never covers the box" stays machine-checkable: both rectangles
# and their overlap in px are emitted.
# Rails: Esc cancels, the redo button returns to the pick layer, and the clock is bounded by -MaxMs (default 5
# minutes) because this window covers the whole desktop. On timeout the typed text is still written out -- our
# own timer never eats a person's sentence.
# Encoding rule (DM-011): UTF-8 BOM + CRLF + pure ASCII. Every string the user reads arrives as a parameter.
[CmdletBinding()]
param(
    [string]$Png = '',
    [int]$X = 0,
    [int]$Y = 0,
    [int]$W = 0,
    [int]$H = 0,
    [string]$Summary = '',
    [string]$Placeholder = '',
    [string]$HintLine = '',
    [string]$LabelSave = 'Save',
    [string]$LabelReselect = 'Redo',
    [string]$LabelCancel = 'Cancel',
    [string]$WarnSmall = '',
    [string]$OutFile = '',
    [int]$MaxMs = 300000,
    [int]$MinSize = 8,
    [switch]$SelfTest = $false,
    [string]$SelfAction = 'save',
    [string]$SelfNote = ''
)

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)

Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
. (Join-Path $PSScriptRoot 'lib\ps-win.ps1')
. (Join-Path $PSScriptRoot 'lib\ps-frozen.ps1')
Initialize-DeskMarkWin

$vs = [System.Windows.Forms.SystemInformation]::VirtualScreen
$script:cover = [ordered]@{ x = [int]$vs.X; y = [int]$vs.Y; w = [int]$vs.Width; h = [int]$vs.Height }
$seed = Get-DeskMarkScaleAt ([int]($X + [Math]::Max(1, [int]($W / 2)))) ([int]($Y + [Math]::Max(1, [int]($H / 2))))
$script:scale = [double]$seed.scale
$script:scaleVia = [string]$seed.via
$unit = [Math]::Max(1, [int]([Math]::Round($script:scale)))
$script:unit = $unit

# Screen-pixel truth. Coordinates are mapped through RectangleToScreen (not assumed from $vs) because a shell
# that re-places the window once certified a 513x260 box as "full screen" (live 12-27).
$script:box = [ordered]@{ x = [int]$X; y = [int]$Y; w = [int]$W; h = [int]$H }
$script:startBox = [ordered]@{ x = [int]$X; y = [int]$Y; w = [int]$W; h = [int]$H }
$script:card = [ordered]@{ x = 0; y = 0; w = 0; h = 0; forced = $false }
$script:adjusted = $false
$script:action = 'cancel'
$script:note = ''
$script:warn = ''
$script:pngOk = $false
$script:focused = $false
$script:reason = ''
$script:dragMode = ''
$script:dragHandle = -1
$script:dragFrom = $null
$script:boxFrom = $null
$script:hwndValue = [long]0
$script:workArea = Get-DeskMarkWorkAreaAt ([int]($X + [Math]::Max(1, [int]($W / 2)))) ([int]($Y + [Math]::Max(1, [int]($H / 2))))

$img = $null
if ($Png -and (Test-Path -LiteralPath $Png)) {
    try {
        $img = [System.Drawing.Image]::FromFile($Png)
        $script:pngOk = $true
    } catch {
        $script:reason = 'E_FROZEN_PNG: ' + [string]$_.Exception.Message
        if ($script:reason.Length -gt 160) { $script:reason = $script:reason.Substring(0, 160) }
    }
}

# --- local glue ------------------------------------------------------------
function To-ScreenX([int]$clientX) {
    $one = New-Object System.Drawing.Rectangle([int]$clientX, 0, 1, 1)
    return [int]$fz.RectangleToScreen($one).X
}
function To-ScreenY([int]$clientY) {
    $one = New-Object System.Drawing.Rectangle(0, [int]$clientY, 1, 1)
    return [int]$fz.RectangleToScreen($one).Y
}
function To-ClientX([int]$screenX) { return [int]($screenX - [int]$script:cover.x) }
function To-ClientY([int]$screenY) { return [int]($screenY - [int]$script:cover.y) }

function Set-Box([int]$bx, [int]$by, [int]$bw, [int]$bh) {
    $next = Get-DeskMarkClampBox -X $bx -Y $by -W $bw -H $bh -Cover $script:cover -Lo $MinSize
    $script:box = $next
    $script:paint.box = $next
    if ($next.x -ne $script:startBox.x -or $next.y -ne $script:startBox.y -or
        $next.w -ne $script:startBox.w -or $next.h -ne $script:startBox.h) { $script:adjusted = $true }
    $fz.Invalidate()
}

function Reposition-Card([bool]$force) {
    if (-not $script:cardCtl) { return }
    $cw = [int]$script:card.w
    $ch = [int]$script:card.h
    $was = [ordered]@{ x = [int]$script:card.x; y = [int]$script:card.y; w = $cw; h = $ch }
    # Hysteresis: once the card sits clear of the box it stays put. Re-solving on every pixel of a drag makes
    # it hop between edges, which reads as the tool flickering rather than following. A card that had to be
    # forced (no legal spot existed) keeps re-searching so it can escape as soon as the box gets smaller.
    if (-not $force -and -not [bool]$script:card.forced -and (Get-DeskMarkOverlapPx $was $script:box) -eq 0) { return }
    $spot = Get-DeskMarkCardSpot $script:box $script:workArea $cw $ch (12 * $unit)
    $script:card = $spot
    $cx = To-ClientX ([int]$spot.x)
    $cy = To-ClientY ([int]$spot.y)
    $script:cardCtl.Location = New-Object System.Drawing.Point([int]$cx, [int]$cy)
}

function Do-Save() {
    $script:note = [string]$script:txtInput.Text
    if ([int]$script:box.w -lt $MinSize -or [int]$script:box.h -lt $MinSize) {
        # Too small to mean anything: say so on the canvas and keep the window open so he can drag it bigger.
        $script:warn = if ($WarnSmall) { $WarnSmall } else { 'box too small' }
        $script:action = 'small'
        $fz.Invalidate()
        return
    }
    $script:warn = ''
    $script:action = 'save'
    $fz.Close()
}

function Do-Close([string]$what, [string]$why) {
    $script:note = [string]$script:txtInput.Text
    $script:action = $what
    $script:reason = $why
    $fz.Close()
}

function Key-Handled($e) {
    if (-not $e.Alt) { return $false }
    $k = [string]$e.KeyCode
    if (@('Left', 'Right', 'Up', 'Down') -notcontains $k) { return $false }
    $step = if ($e.Shift) { 10 } else { 1 }
    if ($k -eq 'Left') { Set-Box ([int]$script:box.x - $step) ([int]$script:box.y) ([int]$script:box.w) ([int]$script:box.h) }
    if ($k -eq 'Right') { Set-Box ([int]($script:box.x + $step)) ([int]$script:box.y) ([int]$script:box.w) ([int]$script:box.h) }
    if ($k -eq 'Up') { Set-Box ([int]$script:box.x) ([int]$script:box.y - $step) ([int]$script:box.w) ([int]$script:box.h) }
    if ($k -eq 'Down') { Set-Box ([int]$script:box.x) ([int]($script:box.y + $step)) ([int]$script:box.w) ([int]$script:box.h) }
    Reposition-Card $false
    # Without this the caret in the text box also moves and the keystroke lands in the note.
    $e.SuppressKeyPress = $true
    return $true
}

# --- the window ------------------------------------------------------------
$fz = New-Object System.Windows.Forms.Form
$fz.FormBorderStyle = 'None'
$fz.MaximizeBox = $false
$fz.MinimizeBox = $false
$fz.ShowInTaskbar = $false
$fz.ShowIcon = $false
$fz.TopMost = $true
$fz.StartPosition = [System.Windows.Forms.FormStartPosition]::Manual
$fz.Bounds = $vs
$fz.BackColor = [System.Drawing.Color]::Black
$fz.KeyPreview = $true
$fz.Text = 'DeskMark freeze frame'
# AutoScale off: the shell rescaling Bounds after we set it is what turned a full-screen layer into a
# 513x260 box, and here it would silently drop the card on top of the frame.
$fz.AutoScaleMode = [System.Windows.Forms.AutoScaleMode]::None

$pen = New-Object System.Drawing.Pen([System.Drawing.Color]::Red, 2)
$dim = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(127, 0, 0, 0))
$plate = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(235, 12, 14, 20))
$gripFill = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::White)
$gripPen = New-Object System.Drawing.Pen([System.Drawing.Color]::Red, 1)
$txtFont = New-Object System.Drawing.Font('Segoe UI', [single]10)
$sumFont = New-Object System.Drawing.Font('Segoe UI', [single]11, [System.Drawing.FontStyle]::Bold)

$script:paint = [ordered]@{
    img = $img; pngOk = $false; box = $script:box; cover = $script:cover; unit = $unit
    pen = $pen; dim = $dim; plate = $plate; gripFill = $gripFill; gripPen = $gripPen
    txtFont = $txtFont; sumFont = $sumFont; warn = ''
}
function Sync-Paint {
    $script:paint.pngOk = [bool]$script:pngOk
    $script:paint.box = $script:box
    $script:paint.cover = $script:cover
    $script:paint.warn = [string]$script:warn
}

$fz.Add_Paint([System.Windows.Forms.PaintEventHandler] {
        param($s, $e)
        # A throw in here would otherwise raise WinForms' unhandled-exception dialog on top of the user's
        # whole screen and wedge the message loop (that is what made the 12-27 self-test take 19 seconds).
        try {
            Sync-Paint
            Render-DeskMarkFreeze $e.Graphics $script:paint
        } catch {
            $msg = 'E_FROZEN_PAINT: ' + [string]$_.Exception.Message
            if ($msg.Length -gt 190) { $msg = $msg.Substring(0, 190) }
            if (-not $script:reason) { $script:reason = $msg }
        }
    })

$fz.Add_MouseDown([System.Windows.Forms.MouseEventHandler] {
        param($s, $e)
        if ($e.Button -ne [System.Windows.Forms.MouseButtons]::Left) { return }
        $sx = To-ScreenX ([int]$e.X)
        $sy = To-ScreenY ([int]$e.Y)
        $script:dragFrom = [ordered]@{ x = $sx; y = $sy }
        $script:boxFrom = [ordered]@{ x = [int]$script:box.x; y = [int]$script:box.y; w = [int]$script:box.w; h = [int]$script:box.h }
        $hitHandle = Get-DeskMarkHandleHit $script:box $sx $sy $unit
        if ($hitHandle -ge 0) { $script:dragMode = 'resize'; $script:dragHandle = $hitHandle; return }
        $dot = [ordered]@{ x = $sx; y = $sy; w = 1; h = 1 }
        if ((Get-DeskMarkOverlapPx $dot $script:box) -gt 0) { $script:dragMode = 'move'; return }
        $script:dragMode = ''
    })
$fz.Add_MouseMove([System.Windows.Forms.MouseEventHandler] {
        param($s, $e)
        if (-not $script:dragMode) { return }
        $sx = To-ScreenX ([int]$e.X)
        $sy = To-ScreenY ([int]$e.Y)
        if ($script:dragMode -eq 'resize') {
            $next = Get-DeskMarkResizeBox $script:boxFrom ([int]$script:dragHandle) $sx $sy
            Set-Box ([int]$next.x) ([int]$next.y) ([int]$next.w) ([int]$next.h)
            return
        }
        $dx = $sx - [int]$script:dragFrom.x
        $dy = $sy - [int]$script:dragFrom.y
        Set-Box ([int]($script:boxFrom.x + $dx)) ([int]($script:boxFrom.y + $dy)) ([int]$script:boxFrom.w) ([int]$script:boxFrom.h)
    })
$fz.Add_MouseUp([System.Windows.Forms.MouseEventHandler] {
        param($s, $e)
        if (-not $script:dragMode) { return }
        $script:dragMode = ''
        $script:dragHandle = -1
        Reposition-Card $false
    })
$fz.Add_KeyDown({
        param($s, $e)
        if ($e.KeyCode -eq [System.Windows.Forms.Keys]::Escape) { Do-Close 'cancel' 'user-esc'; return }
        if ($e.Control -and $e.KeyCode -eq [System.Windows.Forms.Keys]::Enter) { Do-Save; return }
        if (Key-Handled $e) { return }
    })
# --- the annotation card ---------------------------------------------------
# Sizes are in logical pixels scaled by the monitor ratio, so the card is the same physical size as the chip.
$sc = $script:scale
$cardW = [int](420 * $sc); $cardH = [int](214 * $sc); $pad = [int](14 * $sc)
$rowH = [int](30 * $sc); $btnW = [int](104 * $sc); $sumH = [int](26 * $sc); $hintH = [int](20 * $sc)
$script:card = [ordered]@{ x = 0; y = 0; w = $cardW; h = $cardH; forced = $false }

$cardCtl = New-Object System.Windows.Forms.Panel
$cardCtl.Width = $cardW
$cardCtl.Height = $cardH
$cardCtl.BackColor = [System.Drawing.Color]::FromArgb(24, 26, 34)
$script:cardCtl = $cardCtl

function New-CardLabel([string]$text, [int]$top, [int]$height, [int]$tone, $font) {
    # Both text rows share one builder so their metrics cannot drift apart later.
    $lab = New-Object System.Windows.Forms.Label
    $lab.Left = $pad
    $lab.Top = $top
    $lab.Width = ($cardW - 2 * $pad)
    $lab.Height = $height
    $lab.ForeColor = [System.Drawing.Color]::FromArgb($tone, $tone, $tone)
    $lab.BackColor = [System.Drawing.Color]::Transparent
    $lab.Font = $font
    $lab.Text = $text
    return $lab
}
$lblSum = New-CardLabel $Summary $pad $sumH 232 $sumFont
[void]$cardCtl.Controls.Add($lblSum)
$lblHint = New-CardLabel $HintLine ($pad + $sumH) $hintH 152 $txtFont
[void]$cardCtl.Controls.Add($lblHint)

$txtInput = New-Object System.Windows.Forms.TextBox
$txtInput.Left = $pad
$txtInput.Top = ($pad + $sumH + $hintH + [int](4 * $unit))
$txtInput.Width = ($cardW - 2 * $pad)
$txtInput.Height = ($cardH - [int]$txtInput.Top - $rowH - [int](24 * $unit))
$txtInput.Multiline = $true
$txtInput.ScrollBars = [System.Windows.Forms.ScrollBars]::Vertical
$txtInput.Font = $txtFont
$txtInput.WordWrap = $true
$txtInput.MaxLength = 4000
$txtInput.Text = [string]$SelfNote
$script:txtInput = $txtInput
[void]$cardCtl.Controls.Add($txtInput)

function New-CardButton([string]$text, [int]$left) {
    $btn = New-Object System.Windows.Forms.Button
    $btn.Left = $left
    $btn.Top = ($cardH - $rowH - $pad)
    $btn.Width = $btnW
    $btn.Height = $rowH
    $btn.Text = $text
    return $btn
}
$btnSave = New-CardButton $LabelSave $pad
$btnSave.Add_Click({ Do-Save })
[void]$cardCtl.Controls.Add($btnSave)

$btnResel = New-CardButton $LabelReselect ($pad + $btnW + [int](8 * $unit))
$btnResel.Add_Click({ Do-Close 'resel' 'user-reselect' })
[void]$cardCtl.Controls.Add($btnResel)

$btnCancel = New-CardButton $LabelCancel ($pad + 2 * ($btnW + [int](8 * $unit)))
$btnCancel.Add_Click({ Do-Close 'cancel' 'user-cancel' })
[void]$cardCtl.Controls.Add($btnCancel)

$fz.Controls.Add($cardCtl)

$fz.Add_Shown({
        $script:hwndValue = [long]$fz.Handle
        $null = Show-DeskMarkWindow ([long]$script:hwndValue)
        $b = $fz.Bounds
        $script:cover = [ordered]@{ x = [int]$b.X; y = [int]$b.Y; w = [int]$b.Width; h = [int]$b.Height }
        Reposition-Card $true
        # If the box arrived too small, say it on the first frame instead of waiting for a refused save.
        if ([int]$script:box.w -lt $MinSize -or [int]$script:box.h -lt $MinSize) {
            $script:warn = if ($WarnSmall) { $WarnSmall } else { 'box too small' }
        }
        $script:focused = [bool]$script:txtInput.Focused
        if (-not $script:focused) { $script:focused = [bool]$script:txtInput.Focus() }
        if ($Placeholder) { Set-DeskMarkCue ([long]$script:txtInput.Handle) $Placeholder }
        if ($SelfTest) {
            # BM_CLICK posted to our OWN button handles: no OS input queue, so the user's mouse and keyboard
            # stay his. Keys cannot be driven this way -- e.Control/e.Alt come from GetKeyState, which a posted
            # message never sets -- so Ctrl+Enter and Alt+arrows stay human-eyes items (picker/README.md).
            # reason keeps the trace so the live leg can tell "posted and landed" from "never got there".
            $hitBtn = $btnSave
            if ($SelfAction -eq 'cancel') { $hitBtn = $btnCancel }
            if ($SelfAction -eq 'resel') { $hitBtn = $btnResel }
            if ($hitBtn -and [long]$hitBtn.Handle -gt 0) {
                # WM_LBUTTONDOWN + WM_LBUTTONUP on the button's own centre. BM_CLICK was tried first and the
                # WinForms Click event never fired from it (live 12-27: handle posted fine, action stayed
                # timeout); the button only raises Click when it saw the press itself.
                $mx = [int]($hitBtn.ClientSize.Width / 2)
                $my = [int]($hitBtn.ClientSize.Height / 2)
                $lParam = [int]($mx -bor ($my -shl 16))
                $hb = [System.IntPtr]$hitBtn.Handle
                [void][DeskMarkWin]::PostMessage($hb, 0x0201, [System.IntPtr]0x0001, [System.IntPtr]$lParam)
                [void][DeskMarkWin]::PostMessage($hb, 0x0202, [System.IntPtr]0x0000, [System.IntPtr]$lParam)
                $script:reason = 'selftest ' + [string]$SelfAction + ' posted ' + [string]$hitBtn.Handle
            } else {
                $script:reason = 'selftest ' + [string]$SelfAction + ' button-handle-missing'
            }
        }
    })

$timer = New-Object System.Windows.Forms.Timer
# Bounded on purpose: this window covers the whole desktop, so "wait forever" would lock the machine.
$budget = [int]$MaxMs
if ($budget -le 0) { $budget = 300000 }
$timer.Interval = [Math]::Max(1000, $budget)
$timer.Add_Tick({
        $script:note = [string]$script:txtInput.Text
        $script:action = 'timeout'
        if (-not $script:reason) { $script:reason = 'E_FROZEN_TIMEOUT' }
        $timer.Stop()
        $fz.Close()
    })
$timer.Start()

$sw = [System.Diagnostics.Stopwatch]::StartNew()
try {
    [void]$fz.ShowDialog()
} finally {
    $timer.Dispose()
    try { if ($img) { $img.Dispose() } } catch { }
    try { $pen.Dispose() } catch { }
    try { $dim.Dispose() } catch { }
    try { $plate.Dispose() } catch { }
    try { $gripFill.Dispose() } catch { }
    try { $gripPen.Dispose() } catch { }
    try { $fz.Dispose() } catch { }
}

$cxOut = To-ClientX ([int]$script:card.x)
$cyOut = To-ClientY ([int]$script:card.y)
$out = [ordered]@{
    freeze = 'deskmark.freeze/1'
    ok = ($script:action -eq 'save')
    action = [string]$script:action
    note = [string]$script:note
    rect = $script:box
    startRect = $script:startBox
    adjusted = [bool]$script:adjusted
    card = $script:card
    cardClient = [ordered]@{ x = [int]$cxOut; y = [int]$cyOut }
    overlapPx = [int](Get-DeskMarkOverlapPx $script:card $script:box)
    pngOk = [bool]$script:pngOk
    focused = [bool]$script:focused
    work = $script:workArea
    warn = [string]$script:warn
    reason = [string]$script:reason
    tookMs = [int]$sw.ElapsedMilliseconds
    hwnd = [string]$script:hwndValue
    screen = $script:cover
    scale = [double]([Math]::Round($script:scale, 3))
    scaleVia = [string]$script:scaleVia
    summary = [string]$Summary
}
function Emit($obj) {
    $json = Write-DeskMarkJson -OutPath $OutFile -Body $obj
    Write-Output $json
}
Emit $out
if ($out.ok) { exit 0 }
if ($script:action -eq 'resel') { exit 4 }
exit 3
