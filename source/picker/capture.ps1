# capture.ps1 -- copy screen pixels into the annotation packet: tight target, red-framed context, window, screen.
# Runs on stock Windows PowerShell 5.1 (GDI+ via System.Drawing); no install, no SDK.
# Output shape: schema/capture.schema.json. Called by picker/capture.cjs, not meant to be typed by hand.
# Encoding rule (DM-011): this file stays UTF-8 BOM + CRLF + pure ASCII, otherwise PS 5.1 reads it as ANSI.
[CmdletBinding()]
param(
    [string]$TargetJson = '',
    [long]$Handle = 0,
    [string]$OutDir = '',
    [int]$Context = 220,
    [string]$Kinds = 'target,context,window',
    [string]$FromPng = '',
    [int]$MaxDim = 2600
)

$ErrorActionPreference = 'Stop'
# PS 5.1 writes the pipeline in the console OEM codepage; force UTF-8 without BOM so Node parses it.
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)

Add-Type -AssemblyName System.Drawing
Add-Type -AssemblyName System.Windows.Forms

if (-not ('DeskMarkCap' -as [type])) {
    Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class DeskMarkCap {
    [StructLayout(LayoutKind.Sequential)] public struct POINT { public int X; public int Y; }
    [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left; public int Top; public int Right; public int Bottom; }
    [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
    [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
    [DllImport("user32.dll")] public static extern IntPtr GetAncestor(IntPtr h, int flags);
    [DllImport("user32.dll")] public static extern IntPtr MonitorFromPoint(POINT p, int flags);
    [DllImport("shcore.dll")] public static extern int GetDpiForMonitor(IntPtr h, int kind, out int dx, out int dy);
}
'@
}

# Without this, a 125%/150% display makes GDI hand back virtualized pixels and the red frame lands off the widget.
[void][DeskMarkCap]::SetProcessDPIAware()

function Get-VirtualBounds {
    $b = $null
    foreach ($s in [System.Windows.Forms.Screen]::AllScreens) {
        if ($null -eq $b) { $b = $s.Bounds } else { $b = [System.Drawing.Rectangle]::Union($b, $s.Bounds) }
    }
    if ($null -eq $b) { throw 'E_NO_SCREEN' }
    return $b
}

function Get-Intersect($a, $b) {
    if ($null -eq $a -or $null -eq $b) { return $null }
    $x = [math]::Max($a.X, $b.X)
    $y = [math]::Max($a.Y, $b.Y)
    $r = [math]::Min($a.Right, $b.Right)
    $t = [math]::Min($a.Bottom, $b.Bottom)
    $w = $r - $x
    $h = $t - $y
    if ($w -lt 1 -or $h -lt 1) { return $null }
    return New-Object System.Drawing.Rectangle($x, $y, $w, $h)
}

function Get-Scale($rect) {
    try {
        # New-Object Type(a,b) cannot bind a struct ctor on PS 5.1 (measured: CannotFindAppropriateCtor),
        # so build the POINT by field assignment.
        $pt = New-Object DeskMarkCap+POINT
        $pt.X = $rect.X + [int]($rect.Width / 2)
        $pt.Y = $rect.Y + [int]($rect.Height / 2)
        $mon = [DeskMarkCap]::MonitorFromPoint($pt, 1)
        if ($mon -eq [IntPtr]::Zero) { return 0 }
        $dx = 96
        $dy = 96
        [void][DeskMarkCap]::GetDpiForMonitor($mon, 0, [ref]$dx, [ref]$dy)
        if ($dx -le 0) { return 0 }
        return [math]::Round($dx / 96.0, 4)
    } catch { return 0 }
}

# Early exit on the first lit pixel: "all black" only claims what we actually sampled.
function Test-AllBlack($bmp) {
    $stepX = [math]::Max(1, [int]($bmp.Width / 60))
    $stepY = [math]::Max(1, [int]($bmp.Height / 60))
    $seen = 0
    for ($y = 0; $y -lt $bmp.Height; $y += $stepY) {
        for ($x = 0; $x -lt $bmp.Width; $x += $stepX) {
            $c = $bmp.GetPixel($x, $y)
            $seen = $seen + 1
            if ($c.A -gt 0 -and ($c.R -gt 8 -or $c.G -gt 8 -or $c.B -gt 8)) { return $false }
        }
    }
    return ($seen -gt 0)
}

function Draw-Mark($g, $mark, $src) {
    if ($null -eq $mark) { return $false }
    $x = $mark.X - $src.X
    $y = $mark.Y - $src.Y
    if ($x -gt $src.Width -or $y -gt $src.Height -or ($x + $mark.Width) -lt 0 -or ($y + $mark.Height) -lt 0) { return $false }
    $pen = New-Object System.Drawing.Pen([System.Drawing.Color]::Red, 3)
    try {
        $g.DrawRectangle($pen, [single]$x, [single]$y, [single][math]::Max(1, $mark.Width - 1), [single][math]::Max(1, $mark.Height - 1))
    } finally {
        $pen.Dispose()
    }
    return $true
}

function New-Shot($kind, $file, $src, $mark) {
    $item = [ordered]@{ kind = $kind; file = $file; marked = $false; allBlack = $false; failed = $false }
    try {
        if ($null -eq $src) { throw 'E_EMPTY_REGION' }
        if ($src.Width -gt $MaxDim -or $src.Height -gt $MaxDim) {
            $item.reason = 'region too big for one shot (' + $src.Width + 'x' + $src.Height + '), capped at ' + $MaxDim
            $item.failed = $true
            return $item
        }
        $bmp = New-Object System.Drawing.Bitmap([math]::Max(1, $src.Width), [math]::Max(1, $src.Height))
        try {
            $g = [System.Drawing.Graphics]::FromImage($bmp)
            try {
                if ($frameBad) { throw $frameBad }
                if ($fromImg) {
                    $dest = New-Object System.Drawing.Rectangle(0, 0, $src.Width, $src.Height)
                    $region = New-Object System.Drawing.Rectangle($src.X, $src.Y, $src.Width, $src.Height)
                    $g.DrawImage($fromImg, $dest, $region, [System.Drawing.GraphicsUnit]::Pixel)
                } else {
                    $g.CopyFromScreen($src.X, $src.Y, 0, 0, $bmp.Size, [System.Drawing.CopyPixelOperation]::SourceCopy)
                }
                $item.marked = Draw-Mark $g $mark $src
            } finally {
                $g.Dispose()
            }
            $item.allBlack = Test-AllBlack $bmp
            $out = Join-Path $OutDir $file
            $bmp.Save($out, [System.Drawing.Imaging.ImageFormat]::Png)
        } finally {
            $bmp.Dispose()
        }
        $item.w = [int]$src.Width
        $item.h = [int]$src.Height
        $item.bytes = [int](New-Object System.IO.FileInfo($out)).Length
        $item.monitor = [string]([System.Windows.Forms.Screen]::FromPoint((New-Object System.Drawing.Point(($src.X + [int]($src.Width / 2)), ($src.Y + [int]($src.Height / 2))))).DeviceName)
        $sc = Get-Scale $src
        if ($sc -gt 0) { $item.scale = $sc }
        if ($item.allBlack) {
            $item.reason = 'whole frame is black: window likely blocks capture (SetWindowDisplayAffinity) or is not actually visible'
        }
    } catch {
        $item.failed = $true
        $item.marked = $false
        $item.allBlack = $false
        $msg = [string]$_.Exception.Message
        if ($msg.Length -gt 240) { $msg = $msg.Substring(0, 240) }
        $item.reason = $msg
    }
    return $item
}

function Get-WindowRect($h) {
    if ($h -eq 0) { return $null }
    # A WinForms/Chrome control has its OWN hwnd; grabbing that gives back a picture of the widget, not the window.
    # GA_ROOT = 2 (GA_PARENT is 1, GA_ROOTOWNER is 3; passing 0 returns NULL -- measured 2026-12-27).
    $root = [DeskMarkCap]::GetAncestor([IntPtr]$h, 2)
    if ($root -ne [IntPtr]::Zero) { $h = [long]$root }
    $r = New-Object DeskMarkCap+RECT
    if (-not [DeskMarkCap]::GetWindowRect([IntPtr]$h, [ref]$r)) { return $null }
    return New-Object System.Drawing.Rectangle($r.Left, $r.Top, ($r.Right - $r.Left), ($r.Bottom - $r.Top))
}

if (-not $OutDir) { throw 'E_NO_OUTDIR' }
if (-not (Test-Path -LiteralPath $OutDir)) { [void](New-Item -ItemType Directory -Path $OutDir -Force) }

$sw = [System.Diagnostics.Stopwatch]::StartNew()
$virtual = Get-VirtualBounds
# -FromPng: cut the pictures out of the frame the user actually signed off on (freeze.ps1 grabbed it at
# mouse-up) instead of re-reading the live screen. Same red frame, same all-black judgement, one code path --
# a second grab function is how the two would drift and the packet would stop matching what he saw.
$fromImg = $null
$frameBad = ''
if ($FromPng) {
    if (-not (Test-Path -LiteralPath $FromPng)) {
        $frameBad = 'E_FROZEN_MISSING: the frozen frame is no longer on disk'
    } else {
        try { $fromImg = [System.Drawing.Image]::FromFile($FromPng) } catch { $frameBad = 'E_FROZEN_OPEN: ' + [string]$_.Exception.Message }
    }
    if ($fromImg -and ([Math]::Abs([int]$fromImg.Width - [int]$virtual.Width) -gt 2 -or [Math]::Abs([int]$fromImg.Height - [int]$virtual.Height) -gt 2)) {
        # A size change means the monitor layout moved between the grab and now; cropping anyway would ship a
        # red frame around the wrong pixels, so refuse and say which two numbers disagree.
        $frameBad = 'E_FROZEN_SIZE: frame ' + [string]$fromImg.Width + 'x' + [string]$fromImg.Height + ' but screen ' + [string]$virtual.Width + 'x' + [string]$virtual.Height
        try { $fromImg.Dispose() } catch { }
        $fromImg = $null
    }
}
$results = New-Object System.Collections.ArrayList
$target = $null
$badTarget = ''
if ($TargetJson) {
    try {
        $j = $TargetJson | ConvertFrom-Json
        $target = New-Object System.Drawing.Rectangle([int]$j.x, [int]$j.y, [int]$j.w, [int]$j.h)
    } catch {
        $target = $null
        $badTarget = 'E_TARGET_JSON'
    }
} else {
    $badTarget = 'E_NO_TARGET'
}
$target = Get-Intersect $target $virtual
if ($null -eq $target) {
    if (-not $badTarget) { $badTarget = 'E_TARGET_OFFSCREEN' }
}

$want = @($Kinds.Split(',') | ForEach-Object { $_.Trim() } | Where-Object { $_ })
foreach ($k in $want) {
    $src = $null
    $mark = $null
    if ($k -eq 'target') { $src = $target }
    elseif ($k -eq 'context') {
        if ($null -ne $target) {
            $src = Get-Intersect (New-Object System.Drawing.Rectangle(($target.X - $Context), ($target.Y - $Context), ($target.Width + $Context * 2), ($target.Height + $Context * 2))) $virtual
            $mark = $target
        }
    } elseif ($k -eq 'window') {
        $src = Get-Intersect (Get-WindowRect $Handle) $virtual
        $mark = $target
    } elseif ($k -eq 'screen') {
        if ($null -ne $target) {
            $pt = New-Object System.Drawing.Point(($target.X + [int]($target.Width / 2)), ($target.Y + [int]($target.Height / 2)))
            $src = Get-Intersect ([System.Windows.Forms.Screen]::FromPoint($pt).Bounds) $virtual
            $mark = $target
        }
    }
    if ($null -eq $src) {
        $reason = 'nothing to grab'
        if ($badTarget) { $reason = $badTarget + ': target rect is empty or off every screen' }
        elseif ($k -eq 'window') { $reason = 'no usable window handle (the app gave 0, or the window is gone)' }
        [void]$results.Add([ordered]@{ kind = $k; file = ($k + '.png'); marked = $false; failed = $true; allBlack = $false; reason = $reason })
        continue
    }
    [void]$results.Add((New-Shot $k ($k + '.png') $src $mark))
}
$sw.Stop()
# FromFile keeps the PNG locked until disposed; the packet dir must stay copyable right after this run.
if ($fromImg) { try { $fromImg.Dispose() } catch { } }

if ($results.Count -eq 0) {
    [void]$results.Add([ordered]@{ kind = 'target'; file = 'target.png'; marked = $false; failed = $true; allBlack = $false; reason = 'E_NO_KINDS: nothing was asked for' })
}

$items = @()
foreach ($r in $results) { $items += ($r | ConvertTo-Json -Compress) }
$v = [ordered]@{ x = [int]$virtual.X; y = [int]$virtual.Y; w = [int]$virtual.Width; h = [int]$virtual.Height }
$line = '{"capture":"deskmark.capture/1","tookMs":' + [int]$sw.ElapsedMilliseconds + ',"virtual":' + ($v | ConvertTo-Json -Compress) + ',"images":[' + ($items -join ',') + ']}'
Write-Output $line
