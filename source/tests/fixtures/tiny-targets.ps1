# tiny-targets.ps1 -- R2-5 靶子窗：一扇装得下 19 个"日常大小"小控件的应用样机。
# 为什么需要它：护城河 A/B 包要的是"目标面积 < 全屏 0.2%"的真小目标（工具栏图标、行内小按钮），
# 用户自己的窗口不能拿来做实验（会把他正在看的东西寄给外部模型），所以自己造一扇看起来像真应用的窗。
# 每个目标都带 tooltip 与功能含义，含义表随 parts 一起吐出去，出题与判卷都读同一份真源。
# 用法：powershell -File tests/fixtures/tiny-targets.ps1 -DoneFile x.done.flag -CmdFile x.cmd [-TimeoutMs 600000]
# 编码规矩（DM-011）：UTF-8 BOM + CRLF + 纯 ASCII（正文注释除外，一律走 ASCII）。
[CmdletBinding()]
param(
    [string]$DoneFile = '',
    [string]$CmdFile = '',
    [int]$TimeoutMs = 120000,
    # Parent-death guard, same reason as sandbox-form.ps1: a leftover window is the user's screen, not ours.
    [int]$ParentPid = 0,
    [int]$Left = 200,
    [int]$Top = 140,
    [int]$Width = 1300,
    [int]$Height = 880,
    [string]$Title = 'DeskMark tiny targets',
    [int]$RaiseMs = 150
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
    [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr h, IntPtr a, int x, int y, int cx, int cy, uint f);
}
'@
}
[void][DeskMarkCap]::SetProcessDPIAware()

$form = New-Object System.Windows.Forms.Form
$form.Text = $Title
$form.StartPosition = 'Manual'
$form.Location = New-Object System.Drawing.Point($Left, $Top)
$form.Size = New-Object System.Drawing.Size($Width, $Height)
$form.AutoScaleMode = 'None'
$form.BackColor = [System.Drawing.Color]::FromArgb(246, 247, 249)

# glyph, meaning, function sentence (what a correct answer should say)
$toolbar = @(
    @('tbSave', [char]0xE74E, 'save', 'Persist the current order draft to disk'),
    @('tbOpen', [char]0xE8E5, 'open', 'Open an existing order file'),
    @('tbCopy', [char]0xE8C8, 'copy', 'Copy the selected order rows'),
    @('tbCut', [char]0xE8C6, 'cut', 'Cut the selected order rows'),
    @('tbPaste', [char]0xE77F, 'paste', 'Paste rows into the order table'),
    @('tbUndo', [char]0xE7A7, 'undo', 'Undo the last edit'),
    @('tbRedo', [char]0xE7A6, 'redo', 'Redo the undone edit'),
    @('tbPrint', [char]0xE749, 'print', 'Send the order to the printer'),
    @('tbFind', [char]0xE721, 'find', 'Search inside the order list'),
    @('tbSettings', [char]0xE713, 'settings', 'Open application settings'),
    @('tbDelete', [char]0xE74D, 'delete', 'Delete the selected order row'),
    @('tbRefresh', [char]0xE72C, 'refresh', 'Reload the queue from the server')
)
$rail = @(
    @('rbStar', [char]0xE734, 'star', 'Mark this order as favourite'),
    @('rbPin', [char]0xE718, 'pin', 'Pin the panel so it stays open'),
    @('rbShare', [char]0xE72D, 'share', 'Share the order link with a colleague'),
    @('rbMore', [char]0xE712, 'more', 'Reveal the overflow command menu')
)

$glyphFont = New-Object System.Drawing.Font('Segoe MDL2 Assets', 11)
$smallFont = New-Object System.Drawing.Font('Segoe UI', 8.5)
$targets = New-Object System.Collections.ArrayList
$truth = New-Object System.Collections.ArrayList

function Add-Tiny($parent, $spec, $x, $y, $w, $h, $kind) {
    $b = New-Object System.Windows.Forms.Button
    $b.Text = [string]$spec[1]
    $b.Font = $glyphFont
    $b.SetBounds($x, $y, $w, $h)
    $b.FlatStyle = 'Flat'
    $b.FlatAppearance.BorderSize = 0
    $b.BackColor = [System.Drawing.Color]::FromArgb(238, 240, 244)
    $b.AccessibleName = [string]$spec[2]
    $tip = New-Object System.Windows.Forms.ToolTip
    $tip.SetToolTip($b, [string]$spec[3])
    [void]$parent.Controls.Add($b)
    [void]$targets.Add([pscustomobject]@{ id = [string]$spec[0]; ctl = $b; tip = $tip })
    [void]$truth.Add([ordered]@{ id = [string]$spec[0]; kind = $kind; glyph = [string]$spec[1]; meaning = [string]$spec[2]; function = [string]$spec[3] })
    return $b
}

$bar = New-Object System.Windows.Forms.Panel
$bar.SetBounds(0, 0, $Width - 2, 38)
$bar.BackColor = [System.Drawing.Color]::FromArgb(229, 232, 237)
$form.Controls.Add($bar)
for ($i = 0; $i -lt $toolbar.Count; $i += 1) {
    [void](Add-Tiny $bar $toolbar[$i] (10 + $i * 31) 6 26 26 'toolbar')
}

$help = New-Object System.Windows.Forms.Button
$help.Text = [string][char]0xE897
$help.Font = New-Object System.Drawing.Font('Segoe MDL2 Assets', 9)
$help.SetBounds($Width - 40, 8, 20, 20)
$help.FlatStyle = 'Flat'
$help.AccessibleName = 'help'
$helpTip = New-Object System.Windows.Forms.ToolTip
$helpTip.SetToolTip($help, 'Open the keyboard shortcut list')
$form.Controls.Add($help)
[void]$targets.Add([pscustomobject]@{ id = 'tbHelp'; ctl = $help; tip = $helpTip })
[void]$truth.Add([ordered]@{ id = 'tbHelp'; kind = 'corner'; glyph = [string][char]0xE897; meaning = 'help'; function = 'Open the keyboard shortcut list' })

$railPanel = New-Object System.Windows.Forms.Panel
$railPanel.SetBounds($Width - 46, 60, 34, 200)
$railPanel.BackColor = [System.Drawing.Color]::FromArgb(236, 238, 242)
$form.Controls.Add($railPanel)
for ($i = 0; $i -lt $rail.Count; $i += 1) {
    [void](Add-Tiny $railPanel $rail[$i] 6 (8 + $i * 28) 22 22 'rail')
}

$list = New-Object System.Windows.Forms.DataGridView
$list.SetBounds(16, 60, $Width - 90, 620)
$list.ColumnHeadersHeightSizeMode = 'DisableResizing'
$list.AllowUserToAddRows = $false
$list.RowHeadersWidth = 26
$list.Font = $smallFont
[void]$list.Columns.Add('no', 'No')
[void]$list.Columns.Add('cust', 'Customer')
[void]$list.Columns.Add('item', 'Item')
[void]$list.Columns.Add('qty', 'Qty')
[void]$list.Columns.Add('state', 'State')
for ($i = 0; $i -lt 24; $i += 1) {
    [void]$list.Rows.Add(('{0:d3}' -f ($i + 1)), ('cust-' + (1000 + $i * 7)), ('part-' + (20 + $i)), (1 + ($i % 5)), ('queued' + ($i % 3)))
}
$list.Columns[0].Width = 44
$list.Columns[3].Width = 42
$list.Columns[4].Width = 66
$form.Controls.Add($list)

# Two inline micro-links in the status bar: the "sub-0.2% target" a real user actually points at.
$status = New-Object System.Windows.Forms.Panel
$status.SetBounds(0, $Height - 62, $Width - 2, 26)
$status.BackColor = [System.Drawing.Color]::FromArgb(233, 236, 240)
$form.Controls.Add($status)
$linkA = New-Object System.Windows.Forms.LinkLabel
$linkA.Text = 'v1.4.2'
$linkA.Font = $smallFont
$linkA.SetBounds(12, 4, 40, 16)
$linkA.AccessibleName = 'version link'
$status.Controls.Add($linkA)
[void]$targets.Add([pscustomobject]@{ id = 'sbVersion'; ctl = $linkA; tip = (New-Object System.Windows.Forms.ToolTip) })
[void]$truth.Add([ordered]@{ id = 'sbVersion'; kind = 'statuslink'; glyph = ''; meaning = 'build version link'; function = 'Show the about/build page' })
$linkB = New-Object System.Windows.Forms.LinkLabel
$linkB.Text = 'synced'
$linkB.Font = $smallFont
$linkB.SetBounds(64, 4, 46, 16)
$linkB.AccessibleName = 'sync state'
$status.Controls.Add($linkB)
[void]$targets.Add([pscustomobject]@{ id = 'sbSync'; ctl = $linkB; tip = (New-Object System.Windows.Forms.ToolTip) })
[void]$truth.Add([ordered]@{ id = 'sbSync'; kind = 'statuslink'; glyph = ''; meaning = 'sync state link'; function = 'Force a resync now' })

function Get-ScreenRect($c) {
    $p = $c.PointToScreen([System.Drawing.Point]::Empty)
    return [ordered]@{ x = [int]$p.X; y = [int]$p.Y; w = [int]$c.Width; h = [int]$c.Height }
}

$script:seq = 0
function Emit() {
    $script:seq = $script:seq + 1
    $parts = New-Object System.Collections.ArrayList
    foreach ($t in $targets) {
        $tm = $truth | Where-Object { $_.id -eq $t.id } | Select-Object -First 1
        [void]$parts.Add([ordered]@{ id = $t.id; rect = (Get-ScreenRect $t.ctl); meaning = $tm.meaning; function = $tm.function; kind = $tm.kind })
    }
    $b = $form.Bounds
    [ordered]@{
        seq = $script:seq
        handle = [long]$form.Handle
        window = [ordered]@{ x = [int]$b.X; y = [int]$b.Y; w = [int]$b.Width; h = [int]$b.Height }
        title = [string]$form.Text
        parts = $parts
    } | ConvertTo-Json -Compress -Depth 6
}

Write-Output (Emit)
$lastRaise = 0
$lastCmd = ''
$lastParent = 0
$sw = [System.Diagnostics.Stopwatch]::StartNew()
while ($sw.ElapsedMilliseconds -lt $TimeoutMs) {
    if ($DoneFile -and (Test-Path -LiteralPath $DoneFile)) { break }
    if ($ParentPid -gt 0 -and ([Environment]::TickCount - $lastParent) -ge 500) {
        $lastParent = [Environment]::TickCount
        if (-not (Get-Process -Id $ParentPid -ErrorAction SilentlyContinue)) { break }
    }
    if ($RaiseMs -gt 0 -and (([Environment]::TickCount - $lastRaise) -ge $RaiseMs)) {
        # BringToFront only re-orders inside the non-topmost band; a resident topmost app still wins the pixels.
        [void][DeskMarkCap]::SetWindowPos($form.Handle, [IntPtr](-1), 0, 0, 0, 0, 0x0043)
        $lastRaise = [Environment]::TickCount
    }
    if ($CmdFile -and (Test-Path -LiteralPath $CmdFile)) {
        $cmd = ''
        try { $cmd = [string](Get-Content -LiteralPath $CmdFile -Raw -Encoding UTF8 -ErrorAction Stop) } catch { $cmd = '' }
        $cmd = $cmd.Trim()
        if ($cmd -and ($cmd -ne $lastCmd)) {
            $lastCmd = $cmd
            foreach ($line in ($cmd -split '\r?\n')) {
                $kv = $line -split '=', 2
                if ($kv.Count -ne 2) { continue }
                switch ($kv[0].Trim().ToLowerInvariant()) {
                    'emit' { Write-Output (Emit) }
                    'title' { $form.Text = $kv[1].Trim(); Write-Output (Emit) }
                }
            }
        }
    }
    Start-Sleep -Milliseconds 60
    [void][System.Windows.Forms.Application]::DoEvents()
}
$form.Dispose()
