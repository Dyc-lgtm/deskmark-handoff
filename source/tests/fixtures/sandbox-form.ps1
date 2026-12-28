# sandbox-form.ps1 -- a window we own, so live capture tests never point at the user's real apps.
# Prints one JSON line with the physical-pixel rects, then sits there until $DoneFile appears.
# It also polls $CmdFile: each new content applies a real perturbation (move/size/title/label) and
# re-emits the rects. Reason: an external SetWindowPos was silently failing, so "identity survived
# the move" was a vacuous pass on a window that never moved. Perturbations must be provable.
# Encoding rule (DM-011): UTF-8 BOM + CRLF + pure ASCII.
[CmdletBinding()]
param(
    [string]$DoneFile = '',
    [string]$CmdFile = '',
    [int]$TimeoutMs = 60000,
    # The harness can hang or get killed, and its exit hooks then never run. A fixture window left
    # on the user's desktop is a real disturbance, so we close ourselves 500ms after the parent dies.
    [int]$ParentPid = 0,
    [int]$Left = 320,
    [int]$Top = 260,
    [int]$Width = 640,
    [int]$Height = 420,
    [string]$Title = 'DeskMark sandbox',
    [string]$LabelText = 'DESKMARK SANDBOX - capture fixture, nothing here is user data',
    # Re-assert topmost every N ms. A resident always-on-top app on the desktop can otherwise
    # silently win the pixel we aim at, and the picker would then describe that other app.
    [int]$RaiseMs = 0,
    # 9-level container nest: pushes the ancestor walker past its MaxAncestors=6 cap
    # without touching any app the user owns.
    [switch]$Deep,
    # Top-left fixed controls never move when the window grows, so a resize leg is vacuous.
    # With -Anchor the label/row/panel follow the window edge the way real apps do.
    [switch]$Anchor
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
$form.Text = $Title

$panel = New-Object System.Windows.Forms.Panel
$panel.Location = New-Object System.Drawing.Point($panelX, $panelY)
$panel.Size = New-Object System.Drawing.Size($panelW, $panelH)
$panel.BackColor = [System.Drawing.Color]::FromArgb(0, 90, 200)
$form.Controls.Add($panel)

# Named controls expose control.Name as the UIA AutomationId, so this button is our "exact tier" target.
$btn = New-Object System.Windows.Forms.Button
$btn.Name = 'btnSubmit'
$btn.Text = 'Submit order'
$btn.AccessibleDescription = 'Sends the order to the queue'
$btn.Location = New-Object System.Drawing.Point(20, 120)
$btn.Size = New-Object System.Drawing.Size(140, 34)
$form.Controls.Add($btn)

$edit = New-Object System.Windows.Forms.TextBox
$edit.Name = 'txtCustomer'
$edit.Text = 'draft-7'
$edit.Location = New-Object System.Drawing.Point(200, 120)
$edit.Size = New-Object System.Drawing.Size(220, 28)
$form.Controls.Add($edit)

# A row of five identical, unnamed buttons: the classic "same row, which one" trap (F-003).
$row = New-Object System.Windows.Forms.Panel
$row.Name = 'rowActions'
$row.Location = New-Object System.Drawing.Point(20, 165)
$row.Size = New-Object System.Drawing.Size(420, 34)
$form.Controls.Add($row)
for ($i = 0; $i -lt 5; $i++) {
    $dup = New-Object System.Windows.Forms.Button
    $dup.Text = 'Delete'
    $dup.AccessibleName = 'Delete row ' + $i
    $dup.Location = New-Object System.Drawing.Point(($i * 84), 2)
    $dup.Size = New-Object System.Drawing.Size(76, 30)
    $row.Controls.Add($dup)
}

$label = New-Object System.Windows.Forms.Label
$label.AutoSize = $false
$label.Location = New-Object System.Drawing.Point(20, 200)
$label.Size = New-Object System.Drawing.Size(560, 60)
$label.Text = $LabelText
$label.ForeColor = [System.Drawing.Color]::Black
$form.Controls.Add($label)

if ($Anchor) {
    $panel.Anchor = 'Top,Left,Right'
    $edit.Anchor = 'Top,Left,Right'
    $label.Anchor = 'Top,Left,Right'
    $row.Anchor = 'Bottom,Left,Right'
    $btn.Anchor = 'Top,Left'
    $form.PerformLayout()
}

$script:deepIds = New-Object System.Collections.ArrayList
$script:deepCtl = New-Object System.Collections.ArrayList
if ($Deep) {
    # 9 nested containers under a panel we own: the deepest leaf sits past the probe's
    # MaxAncestors=6 cap, which is the only honest way to test the truncation claim.
    $DeepHost = New-Object System.Windows.Forms.Panel
    $DeepHost.Location = New-Object System.Drawing.Point(24, 268)
    $DeepHost.Size = New-Object System.Drawing.Size(252, 260)
    $DeepHost.BackColor = [System.Drawing.Color]::FromArgb(220, 220, 220)
    $form.Controls.Add($DeepHost)
    $parent = $DeepHost
    for ($d = 0; $d -lt 8; $d++) {
        $inner = New-Object System.Windows.Forms.Panel
        $inner.Location = New-Object System.Drawing.Point(8, 8)
        $inner.Size = New-Object System.Drawing.Size(($parent.Width - 16), ($parent.Height - 16))
        $inner.BackColor = [System.Drawing.Color]::FromArgb(0, (30 + ($d * 22)), 120)
        $parent.Controls.Add($inner)
        $parent = $inner
        [void]$script:deepIds.Add(('deep' + $d))
        [void]$script:deepCtl.Add($inner)
    }
    $tip = New-Object System.Windows.Forms.Label
    $tip.Location = New-Object System.Drawing.Point(4, 4)
    $tip.Size = New-Object System.Drawing.Size(120, 22)
    $tip.Text = 'DEEPNEST-TIP-88'
    $parent.Controls.Add($tip)
    [void]$script:deepIds.Add('deepTip')
    [void]$script:deepCtl.Add($tip)
}

[void]$form.Show()
[System.Windows.Forms.Application]::DoEvents()
Start-Sleep -Milliseconds 350
[System.Windows.Forms.Application]::DoEvents()

function Get-ScreenRect($c) {
    $p = $c.PointToScreen([System.Drawing.Point]::Empty)
    return [ordered]@{ x = [int]$p.X; y = [int]$p.Y; w = [int]$c.Width; h = [int]$c.Height }
}

$script:seq = 0
function Emit() {
    $script:seq = $script:seq + 1
    $parts = New-Object System.Collections.ArrayList
    [void]$parts.Add([ordered]@{ id = 'panel'; aid = ''; rect = (Get-ScreenRect $panel) })
    [void]$parts.Add([ordered]@{ id = 'btn'; aid = $btn.Name; rect = (Get-ScreenRect $btn) })
    [void]$parts.Add([ordered]@{ id = 'edit'; aid = $edit.Name; rect = (Get-ScreenRect $edit) })
    [void]$parts.Add([ordered]@{ id = 'row'; aid = $row.Name; rect = (Get-ScreenRect $row) })
    for ($i = 0; $i -lt $row.Controls.Count; $i++) {
        [void]$parts.Add([ordered]@{ id = ('dup' + $i); aid = ''; rect = (Get-ScreenRect $row.Controls[$i]) })
    }
    [void]$parts.Add([ordered]@{ id = 'label'; aid = ''; rect = (Get-ScreenRect $label) })
    for ($d = 0; $d -lt $script:deepIds.Count; $d++) {
        [void]$parts.Add([ordered]@{ id = $script:deepIds[$d]; aid = ''; rect = (Get-ScreenRect $script:deepCtl[$d]) })
    }
    $b = $form.Bounds
    $out = [ordered]@{
        seq = $script:seq
        handle = [long]$form.Handle
        panelHandle = [long]$panel.Handle
        window = [ordered]@{ x = [int]$b.X; y = [int]$b.Y; w = [int]$b.Width; h = [int]$b.Height }
        title = [string]$form.Text
        labelText = [string]$label.Text
        target = [ordered]@{ x = [int]($b.X + $panelX); y = [int]($b.Y + $panelY); w = $panelW; h = $panelH }
        parts = $parts
    }
    Write-Output ($out | ConvertTo-Json -Compress -Depth 6)
}

Emit

$sw = [System.Diagnostics.Stopwatch]::StartNew()
$lastRaise = 0
$lastCmd = ''
$lastParent = 0
while ($sw.ElapsedMilliseconds -lt $TimeoutMs) {
    if ($DoneFile -and (Test-Path -LiteralPath $DoneFile)) { break }
    if ($ParentPid -gt 0 -and ([Environment]::TickCount - $lastParent) -ge 500) {
        $lastParent = [Environment]::TickCount
        if (-not (Get-Process -Id $ParentPid -ErrorAction SilentlyContinue)) { break }
    }
    if ($CmdFile -and (Test-Path -LiteralPath $CmdFile)) {
        $cmd = ''
        # Read as UTF-8: the harness writes CJK titles here, and the default encoding turns them
        # into mojibake, which then masquerades as "the title change did nothing".
        try { $cmd = [string](Get-Content -LiteralPath $CmdFile -Raw -Encoding UTF8 -ErrorAction Stop) } catch { $cmd = '' }
        $cmd = $cmd.Trim()
        if ($cmd -and ($cmd -ne $lastCmd)) {
            $lastCmd = $cmd
            foreach ($line in ($cmd -split '\r?\n')) {
                $t = $line.Trim()
                if (-not $t) { continue }
                $p = $t -split '\s+', 2
                $verb = $p[0].ToLower()
                $arg = ''
                if ($p.Count -gt 1) { $arg = $p[1].Trim() }
                try {
                    if ($verb -eq 'move') {
                        $xy = $arg -split '\s+'
                        $form.Location = New-Object System.Drawing.Point([int]$xy[0], [int]$xy[1])
                    } elseif ($verb -eq 'size') {
                        $wh = $arg -split '\s+'
                        $form.Size = New-Object System.Drawing.Size([int]$wh[0], [int]$wh[1])
                    } elseif ($verb -eq 'title') {
                        $form.Text = $arg
                    } elseif ($verb -eq 'label') {
                        $label.Text = $arg
                    } elseif ($verb -eq 'edit') {
                        $edit.Text = $arg
                    }
                } catch { Write-Output ('{"seq":' + $script:seq + ',"error":"E_CMD ' + $t.Replace('"', '') + '"}') }
            }
            [System.Windows.Forms.Application]::DoEvents()
            Start-Sleep -Milliseconds 200
            [System.Windows.Forms.Application]::DoEvents()
            Emit
        }
    }
    if ($RaiseMs -gt 0 -and ($sw.ElapsedMilliseconds - $lastRaise) -ge $RaiseMs) {
        $lastRaise = $sw.ElapsedMilliseconds
        $form.TopMost = $false
        $form.TopMost = $true
        $form.BringToFront()
    }
    [System.Windows.Forms.Application]::DoEvents()
    Start-Sleep -Milliseconds 30
}
$form.Close()
[void]$form.Dispose()
