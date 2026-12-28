# ps-win.ps1 -- shared Win32 helpers for DeskMark's interactive windows (overlay / annotate / boxlist).
# Why one file for three scripts: each needs the same ex-style dance (click-through, no-activate) and the same
# physical-pixel screen grab. Three copies is exactly how the 12-27 hint-chip bug could ship twice.
# Usage:  . (Join-Path $PSScriptRoot 'lib\ps-win.ps1')
# Encoding rule (DM-011): UTF-8 BOM + CRLF + pure ASCII -- UI text (Chinese) arrives as parameters, never inline.
if (-not ('DeskMarkWin' -as [type])) {
    Add-Type -AssemblyName System.Windows.Forms
    Add-Type -AssemblyName System.Drawing
    Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class DeskMarkWin {
    [StructLayout(LayoutKind.Sequential)] public struct POINT { public int X; public int Y; }
    [StructLayout(LayoutKind.Sequential)] public struct RECT { public int L; public int T; public int R; public int B; }
    [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
    [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int cx, int cy, uint flags);
    [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int nCmdShow);
    [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
    [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
    [DllImport("user32.dll")] public static extern int GetWindowLong(IntPtr h, int idx);
    [DllImport("user32.dll")] public static extern int SetWindowLong(IntPtr h, int idx, int value);
    [DllImport("user32.dll")] public static extern IntPtr GetConsoleWindow();
    [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr h, uint msg, IntPtr wParam, IntPtr lParam);
    [DllImport("user32.dll")] public static extern IntPtr MonitorFromPoint(POINT pt, int flag);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern IntPtr SendMessageW(IntPtr h, uint msg, IntPtr wParam, string lParam);
    [DllImport("shcore.dll")] public static extern int GetDpiForMonitor(IntPtr hmon, int mode, out uint dx, out uint dy);
}
'@
}

$script:DM_EX_TRANSPARENT = 0x00000020
$script:DM_EX_TOOLWINDOW = 0x00000080
$script:DM_EX_NOACTIVATE = 0x08000000
$script:DM_SWP_NOSIZE = 0x0001
$script:DM_SWP_NOMOVE = 0x0002
$script:DM_SWP_NOACTIVATE = 0x0010
$script:DM_SWP_FRAMECHANGED = 0x0020
$script:DM_SWP_SHOWWINDOW = 0x0040
$script:DM_SWP_NOZORDER = 0x0004

function Initialize-DeskMarkWin {
    # Without DPI awareness every coordinate below comes back virtualized (scaled), which is how a
    # 513x260 box once certified itself as "full screen" (live 12-27).
    [void][DeskMarkWin]::SetProcessDPIAware()
    try {
        $consoleHandle = [DeskMarkWin]::GetConsoleWindow()
        if ($consoleHandle -ne [IntPtr]::Zero) { [void][DeskMarkWin]::ShowWindow($consoleHandle, 0) }
    } catch { }
}

function Get-DeskMarkScreen {
    $vs = [System.Windows.Forms.SystemInformation]::VirtualScreen
    return [ordered]@{ x = [int]$vs.X; y = [int]$vs.Y; w = [int]$vs.Width; h = [int]$vs.Height }
}

function New-DeskMarkPoint {
    param([int]$X, [int]$Y)
    $pt = New-Object DeskMarkWin+POINT
    $pt.X = [int]$X
    $pt.Y = [int]$Y
    return $pt
}

# Per-monitor scale: a frame dragged onto a second monitor running 100% must not be sized by the
# primary screen's DPI.
function Get-DeskMarkScaleAt {
    param([int]$X, [int]$Y)
    $via = 'default-1.0'
    $ratio = 1.0
    try {
        $probePt = New-DeskMarkPoint $X $Y
        $mon = [DeskMarkWin]::MonitorFromPoint($probePt, 1)
        $dpiX = [uint32]0
        $dpiY = [uint32]0
        if ($mon -ne [IntPtr]::Zero -and [DeskMarkWin]::GetDpiForMonitor($mon, 0, [ref]$dpiX, [ref]$dpiY) -eq 0 -and $dpiX -gt 0) {
            $ratio = [double]$dpiX / 96.0
            $via = 'shcore'
        } else { $via = 'monitor-not-found' }
    } catch { $via = 'dpi-call-failed' }
    return [ordered]@{ scale = [double]([Math]::Round($ratio, 3)); via = $via }
}

# The workspace of the monitor a point sits on -- the annotation window must stay inside THIS rectangle,
# not inside the whole virtual screen (a second monitor to the left has negative x).
function Get-DeskMarkWorkAreaAt {
    param([int]$X, [int]$Y)
    try {
        $scr = [System.Windows.Forms.Screen]::FromPoint((New-Object System.Drawing.Point([int]$X, [int]$Y)))
        $wa = $scr.WorkingArea
        return [ordered]@{ x = [int]$wa.X; y = [int]$wa.Y; w = [int]$wa.Width; h = [int]$wa.Height; full = [bool]$scr.Primary }
    } catch {
        $vs = [System.Windows.Forms.SystemInformation]::VirtualScreen
        return [ordered]@{ x = [int]$vs.X; y = [int]$vs.Y; w = [int]$vs.Width; h = [int]$vs.Height; full = $true }
    }
}

function Set-DeskMarkExOr {
    param([long]$Hwnd, [int]$OrBits)
    if ($Hwnd -le 0) { return 0 }
    $handle = [System.IntPtr]$Hwnd
    $now = [DeskMarkWin]::GetWindowLong($handle, -20)
    [void][DeskMarkWin]::SetWindowLong($handle, -20, ([int]$now -bor [int]$OrBits))
    # FRAMECHANGED is not cosmetic: without it the style change is not re-read by the shell until the next resize.
    [void][DeskMarkWin]::SetWindowPos($handle, [IntPtr](-1), 0, 0, 0, 0,
        ($script:DM_SWP_NOSIZE -bor $script:DM_SWP_NOMOVE -bor $script:DM_SWP_NOACTIVATE -bor $script:DM_SWP_FRAMECHANGED))
    return [DeskMarkWin]::GetWindowLong($handle, -20)
}

function Set-DeskMarkClickThrough {
    param([long]$Hwnd)
    return Set-DeskMarkExOr $Hwnd ($script:DM_EX_TRANSPARENT -bor $script:DM_EX_NOACTIVATE -bor $script:DM_EX_TOOLWINDOW)
}

function Set-DeskMarkQuiet {
    # Visible and top-most, but never steals focus -- toasts and hint chips live here.
    param([long]$Hwnd)
    return Set-DeskMarkExOr $Hwnd ($script:DM_EX_NOACTIVATE -bor $script:DM_EX_TOOLWINDOW)
}

function Show-DeskMarkWindow {
    param([long]$Hwnd)
    if ($Hwnd -le 0) { return $false }
    # A process started with SW_HIDE in its startup info (node windowsHide) hands us a created-but-hidden
    # window that still answers mouse messages; force it on screen and re-assert z-order.
    [void][DeskMarkWin]::ShowWindow([System.IntPtr]$Hwnd, 5)
    [void][DeskMarkWin]::SetWindowPos([System.IntPtr]$Hwnd, [IntPtr](-1), 0, 0, 0, 0,
        ($script:DM_SWP_NOMOVE -bor $script:DM_SWP_NOSIZE -bor $script:DM_SWP_NOACTIVATE -bor $script:DM_SWP_SHOWWINDOW))
    return [bool][DeskMarkWin]::IsWindowVisible([System.IntPtr]$Hwnd)
}

# PS 5.1 runs on .NET Framework, where TextBox has no PlaceholderText -- the cue banner is the native way
# and it survives IME focus, unlike painting grey text into Text (which then gets typed over).
function Set-DeskMarkCue {
    param([long]$Hwnd, [string]$Text)
    if ($Hwnd -le 0 -or -not $Text) { return }
    # EM_SETCUEBANNER = 0x1501, wParam 1 keeps the hint visible while the field has focus.
    [void][DeskMarkWin]::SendMessageW([System.IntPtr]$Hwnd, 0x1501, [System.IntPtr]1, [string]$Text)
}

# Freeze frame: grab the whole virtual screen in physical pixels. The pick layer must be hidden for the
# duration of the grab or the "frozen picture" is our own 32% dim (measured 12-27: dim = x0.68 + 0.32 black).
function Save-DeskMarkScreenPng {
    param([string]$OutPath, [long]$HideHwnd = 0)
    $screen = Get-DeskMarkScreen
    $hid = $false
    if ($HideHwnd -gt 0) {
        [void][DeskMarkWin]::ShowWindow([System.IntPtr]$HideHwnd, 0)
        $hid = $true
        [System.Windows.Forms.Application]::DoEvents()
        Start-Sleep -Milliseconds 60
    }
    $meta = [ordered]@{ ok = $false; w = 0; h = 0; via = 'hidden-grab'; reason = '' }
    try {
        $bmp = New-Object System.Drawing.Bitmap([Math]::Max(1, [int]$screen.w), [Math]::Max(1, [int]$screen.h))
        try {
            $gfx = [System.Drawing.Graphics]::FromImage($bmp)
            try {
                $gfx.CopyFromScreen([int]$screen.x, [int]$screen.y, 0, 0, $bmp.Size, [System.Drawing.CopyPixelOperation]::SourceCopy)
            } finally { $gfx.Dispose() }
            $parentDir = Split-Path -Parent $OutPath
            if ($parentDir -and -not (Test-Path -LiteralPath $parentDir)) { New-Item -ItemType Directory -Force -Path $parentDir | Out-Null }
            $bmp.Save($OutPath, [System.Drawing.Imaging.ImageFormat]::Png)
            $meta.ok = $true
            $meta.w = [int]$bmp.Width
            $meta.h = [int]$bmp.Height
        } finally { $bmp.Dispose() }
    } catch {
        $meta.reason = [string]$_.Exception.Message
        if ($meta.reason.Length -gt 160) { $meta.reason = $meta.reason.Substring(0, 160) }
    } finally {
        if ($hid) { [void][DeskMarkWin]::ShowWindow([System.IntPtr]$HideHwnd, 5) }
    }
    $meta.via = if ($hid) { 'layer-hidden' } else { 'no-layer' }
    return $meta
}

function Read-DeskMarkImageRect {
    # Report a PNG's pixel size without loading it into a form (used by the live legs to cross-check
    # that the freeze frame really covers the screen the layer self-reported).
    param([string]$Path)
    if (-not (Test-Path -LiteralPath $Path)) { return $null }
    try {
        $img = [System.Drawing.Image]::FromFile($Path)
        try { return [ordered]@{ w = [int]$img.Width; h = [int]$img.Height } } finally { $img.Dispose() }
    } catch { return $null }
}

function Write-DeskMarkJson {
    param([string]$OutPath, $Body)
    # Return only: a Write-Output here makes every probe print its JSON twice (stdout AND the return value),
    # and the caller's "last non-empty line" reading would then silently depend on both copies matching.
    $json = $Body | ConvertTo-Json -Compress -Depth 8
    if ($OutPath) {
        $parentDir = Split-Path -Parent $OutPath
        if ($parentDir -and -not (Test-Path -LiteralPath $parentDir)) { New-Item -ItemType Directory -Force -Path $parentDir | Out-Null }
        [System.IO.File]::WriteAllText($OutPath, $json, (New-Object System.Text.UTF8Encoding($false)))
    }
    return $json
}
