# uia-probe.ps1 -- read the UI Automation identity of whatever sits at a screen point.
# Runs on stock Windows PowerShell 5.1 (UIAutomationClient ships with .NET Framework); no install, no SDK.
# See docs/ADR-0002 for why this instead of Rust, and schema/probe.schema.json for the output shape.
# Encoding rule (DM-011): this file must stay UTF-8 BOM + CRLF and pure ASCII, otherwise PS 5.1 reads it as ANSI.
[CmdletBinding()]
param(
    [int]$X = -1,
    [int]$Y = -1,
    [int]$MaxAncestors = 6,
    [int]$MaxText = 2000,
    [int]$SiblingIndexCap = 60,
    [int]$SiblingCountCap = 200,
    [int]$AncestorIndexCap = 30,
    [long]$ExpectRoot = 0,
    [switch]$DpiProbeOnly
)

$ErrorActionPreference = 'Stop'

# PS 5.1 writes the pipeline using the console OEM codepage (936 here), which mangles Chinese element
# names before Node ever sees them. Force UTF-8 (no BOM) on the output stream.
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)

Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
Add-Type -AssemblyName WindowsBase
Add-Type -AssemblyName System.Drawing
Add-Type -AssemblyName System.Windows.Forms

if (-not ('DeskMarkWin32' -as [type])) {
    Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
using System.Text;
public static class DeskMarkWin32 {
    [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
    [StructLayout(LayoutKind.Sequential)] public struct POINT { public int X; public int Y; }
    [DllImport("user32.dll")] public static extern bool GetPhysicalCursorPos(out POINT p);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    public static extern int GetWindowText(IntPtr h, StringBuilder s, int max);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    public static extern int GetClassName(IntPtr h, StringBuilder s, int max);
    [DllImport("user32.dll")] public static extern int GetWindowTextLength(IntPtr h);
    [DllImport("user32.dll")] public static extern IntPtr WindowFromPoint(POINT p);
    [DllImport("user32.dll")] public static extern IntPtr GetAncestor(IntPtr h, uint flags);
    [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
    [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left; public int Top; public int Right; public int Bottom; }
    [DllImport("user32.dll")] public static extern bool IsWindow(IntPtr h);
    [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
}
'@
}

# Physical pixels: without this call, a 150% display hands UIA logical coordinates and picks the wrong element.
[void][DeskMarkWin32]::SetProcessDPIAware()

# UIA FromPoint takes the WPF System.Windows.Point, NOT System.Drawing.Point. Passing the
# drawing one fails with MethodArgumentConversionInvalidCastArgument (measured 2026-12-27).
function Get-Point {
    if ($X -ge 0 -and $Y -ge 0) { return New-Object System.Windows.Point($X, $Y) }
    $p = New-Object DeskMarkWin32+POINT
    if (-not [DeskMarkWin32]::GetPhysicalCursorPos([ref]$p)) { throw 'E_CURSOR_POS' }
    return New-Object System.Windows.Point($p.X, $p.Y)
}

function Get-WindowTitle($handle) {
    if ($handle -eq [IntPtr]::Zero) { return '' }
    $len = [DeskMarkWin32]::GetWindowTextLength($handle)
    if ($len -le 0) { return '' }
    $sb = New-Object System.Text.StringBuilder($len + 1)
    [void][DeskMarkWin32]::GetWindowText($handle, $sb, $sb.Capacity)
    return $sb.ToString()
}

function Get-ClassName($handle) {
    if ($handle -eq [IntPtr]::Zero) { return '' }
    $sb = New-Object System.Text.StringBuilder 256
    [void][DeskMarkWin32]::GetClassName($handle, $sb, $sb.Capacity)
    return $sb.ToString()
}

function Get-RootOf($handle) {
    if ($handle -eq [IntPtr]::Zero) { return [IntPtr]::Zero }
    # GA_ROOT = 2 (measured: 0 returns NULL, 3 is GA_ROOTOWNER)
    try {
        $r = [DeskMarkWin32]::GetAncestor($handle, 2)
        if ($r -eq [IntPtr]::Zero) { return $handle }
        return $r
    } catch { return $handle }
}

# The top-level window that owns this element. Chromium/Electron elements report NativeWindowHandle = 0,
# so fall back to the first ancestor that does expose one; Zero means "undecidable", not "no window".
function Get-OwnRoot($el, $rows) {
    try {
        $h = [int]$el.Current.NativeWindowHandle
        if ($h -ne 0) { return Get-RootOf ([IntPtr]$h) }
    } catch { }
    foreach ($row in $rows) {
        $h = [int]$row['nativeWindowHandle']
        if ($h -ne 0) { return Get-RootOf ([IntPtr]$h) }
    }
    return [IntPtr]::Zero
}

# Is the window handle still a live window? Re-checking a saved annotation needs this distinction:
# "handle dead" means the app closed that window, "handle alive but not on top" means someone is
# covering it. Reporting the first as the second (or the reverse) is exactly the F-003 misread.
function Test-Alive($handle) {
    if ($handle -eq [IntPtr]::Zero) { return $false }
    try { return [bool][DeskMarkWin32]::IsWindow($handle) } catch { return $false }
}

# GetWindowRect takes an out-struct; New-Object the struct and pass it by [ref] (a PSCustomObject
# cannot be marshalled here). Zero/negative size = minimized or hidden, treated as "no rect".
function Get-WinRect($handle) {
    if ($handle -eq [IntPtr]::Zero) { return $null }
    try {
        $rc = New-Object DeskMarkWin32+RECT
        if (-not [DeskMarkWin32]::GetWindowRect($handle, [ref]$rc)) { return $null }
        $w = [int]$rc.Right - [int]$rc.Left
        $h = [int]$rc.Bottom - [int]$rc.Top
        if ($w -le 0 -or $h -le 0) { return $null }
        return [ordered]@{ x = [int]$rc.Left; y = [int]$rc.Top; w = $w; h = $h }
    } catch { return $null }
}

function Point-InRect($p, $r) {
    if ($null -eq $r) { return $false }
    return ([int]$p.X -ge [int]$r.x) -and ([int]$p.X -lt ([int]$r.x + [int]$r.w)) -and ([int]$p.Y -ge [int]$r.y) -and ([int]$p.Y -lt ([int]$r.y + [int]$r.h))
}

# Position among same-level siblings is the only thing that tells the 3rd "Delete" button from the 7th.
# UIA has no index property, so we walk. Walking a virtualized list with thousands of rows would hang,
# hence the caps: over cap returns -1, which the caller must treat as "unknown", never as "first".
function Get-SiblingStat($node, $walker, [int]$IndexCap, [int]$CountCap) {
    $res = @{ index = -1; count = -1 }
    if ($null -eq $node) { return $res }
    try {
        $idx = 0
        $cur = $walker.GetPreviousSibling($node)
        while ($null -ne $cur) {
            $idx = $idx + 1
            if ($idx -gt $IndexCap) { return $res }
            $cur = $walker.GetPreviousSibling($cur)
        }
        $next = 0
        $cur = $walker.GetNextSibling($node)
        while ($null -ne $cur) {
            $next = $next + 1
            if ($next -gt $CountCap) { return $res }
            $cur = $walker.GetNextSibling($cur)
        }
        $res.index = $idx
        $res.count = $idx + $next + 1
        return $res
    } catch {
        return $res
    }
}

function Get-ValueText($el) {
    try {
        $pattern = $el.GetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern)
        if ($null -eq $pattern) { return '' }
        $v = ([System.Windows.Automation.ValuePattern]$pattern).Current.Value
        if ($null -eq $v) { return '' }
        if ($v.Length -gt $MaxText) { $v = $v.Substring(0, $MaxText) }
        return $v
    } catch { return '' }
}

function Get-Clickable($el) {
    try {
        $pt = $el.GetClickablePoint()
        return [bool]($pt.X -ge 0 -and $pt.Y -ge 0)
    } catch { return $false }
}

function Convert-Rect($r) {
    if ($null -eq $r) { return $null }
    if ($r.Width -lt 0 -or $r.Height -lt 0) { return $null }
    return [ordered]@{
        x = [math]::Round($r.X)
        y = [math]::Round($r.Y)
        w = [math]::Round($r.Width)
        h = [math]::Round($r.Height)
    }
}

$point = Get-Point
# Screen.FromPoint only accepts a GDI point, a different type from the UIA one, so convert once.
$gdiPoint = New-Object System.Drawing.Point([int]$point.X, [int]$point.Y)
$screen = [System.Windows.Forms.Screen]::FromPoint($gdiPoint)
$el = [System.Windows.Automation.AutomationElement]::FromPoint($point)
if ($null -eq $el) { throw 'E_NO_ELEMENT_AT_POINT' }

$ancestors = New-Object System.Collections.ArrayList
$walker = [System.Windows.Automation.TreeWalker]::ControlViewWalker
$cursor = $walker.GetParent($el)
$guard = 0
while ($null -ne $cursor -and $ancestors.Count -lt $MaxAncestors -and $guard -lt 40) {
    $guard = $guard + 1
    $row = [ordered]@{
        controlType = [string]$cursor.Current.ControlType.ProgrammaticName
        automationId = [string]$cursor.Current.AutomationId
        name = [string]$cursor.Current.Name
        className = [string]$cursor.Current.ClassName
        nativeWindowHandle = [string]$cursor.Current.NativeWindowHandle
    }
    $ast = Get-SiblingStat $cursor $walker $AncestorIndexCap $AncestorIndexCap
    if ($ast.index -ge 0) { $row['siblingIndex'] = $ast.index }
    [void]$ancestors.Add($row)
    $cursor = $walker.GetParent($cursor)
}

$selfStat = Get-SiblingStat $el $walker $SiblingIndexCap $SiblingCountCap

# What is on top at this pixel, and whether that is the window we expected. UIA FromPoint reports the
# topmost element, so at pick time the element's own root normally *is* the window at the point; a
# mismatch there means UIA and Win32 disagree (layered/transparent windows) and is worth flagging.
# At re-check time the caller passes -ExpectRoot (the top-level window stored in the packet), which is
# the only way to separate "someone is covering my window" from "that window is gone":
#   expect handle dead                       -> the window was closed, there is nothing to uncover
#   expect alive, owns this pixel, other on top -> covered
#   expect alive, but this pixel is outside it -> the window moved; that is drift, not occlusion
# WindowFromPoint takes our own POINT struct, not System.Drawing.Point (PS 5.1 will not bind it),
# and GetWindowThreadProcessId needs a real [uint32] reference -- [ref] to an Int32 throws.
$topHwnd = [IntPtr]::Zero
$probePoint = New-Object DeskMarkWin32+POINT
$probePoint.X = [int]$point.X
$probePoint.Y = [int]$point.Y
try { $topHwnd = [DeskMarkWin32]::WindowFromPoint($probePoint) } catch { }
$topRoot = Get-RootOf $topHwnd
$ownRoot = Get-OwnRoot $el @($ancestors.ToArray())
$expectHwnd = [IntPtr]$ExpectRoot
$expectAlive = $false
$expectRect = $null
$covered = $false
$occlKnown = $false
if ($ExpectRoot -gt 0) {
    $expectAlive = Test-Alive $expectHwnd
    $expectRect = Get-WinRect $expectHwnd
    if ($expectAlive -and $null -ne $expectRect -and $topRoot -ne [IntPtr]::Zero) {
        $occlKnown = $true
        if ((Point-InRect $point $expectRect) -and $topRoot -ne $expectHwnd) { $covered = $true }
    }
} elseif ($topRoot -ne [IntPtr]::Zero -and $ownRoot -ne [IntPtr]::Zero) {
    $occlKnown = $true
    if ($topRoot -ne $ownRoot) { $covered = $true }
}
$topPid = [uint32]0
if ($topRoot -ne [IntPtr]::Zero) {
    try { [void][DeskMarkWin32]::GetWindowThreadProcessId($topRoot, [ref]$topPid) } catch { $topPid = [uint32]0 }
}
$topPidInt = [int]$topPid
$topName = ''
if ($topPidInt -gt 0) {
    try { $topName = (Get-Process -Id $topPidInt -ErrorAction Stop).ProcessName } catch { }
}
$topClass = Get-ClassName $topRoot

$handle = $el.Current.NativeWindowHandle
$hwnd = [IntPtr]0
if ($handle -ne 0) { $hwnd = [IntPtr]([int]$handle) }
$processName = ''
try { $processName = (Get-Process -Id $el.Current.ProcessId -ErrorAction Stop).ProcessName } catch { }

$rt = $el.Current.RuntimeId
$rtText = ''
if ($null -ne $rt) { $rtText = ($rt.ToArray() | ForEach-Object { [string]$_ }) -join '.' }

$gfx = [System.Drawing.Graphics]::FromHwnd([IntPtr]::Zero)
$scaleRatio = [math]::Round($gfx.DpiX / 96.0, 4)
$gfx.Dispose()

$out = [ordered]@{
    probe = 'deskmark.probe/2'
    point = [ordered]@{ x = [int]$point.X; y = [int]$point.Y }
    monitor = [string]$screen.DeviceName
    scale = $scaleRatio
    controlType = [string]$el.Current.ControlType.ProgrammaticName
    localizedControlType = [string]$el.Current.LocalizedControlType
    automationId = [string]$el.Current.AutomationId
    name = [string]$el.Current.Name
    className = [string]$el.Current.ClassName
    framework = [string]$el.Current.FrameworkId
    value = Get-ValueText $el
    clickable = Get-Clickable $el
    rect = Convert-Rect $el.Current.BoundingRectangle
    runtimeId = $rtText
    nativeWindowHandle = [string]$handle
    windowTitle = Get-WindowTitle $hwnd
    processId = [int]$el.Current.ProcessId
    processName = $processName
    isEnabled = [bool]$el.Current.IsEnabled
    isOffscreen = [bool]$el.Current.IsOffscreen
    hasKeyboardFocus = [bool]$el.Current.HasKeyboardFocus
    ancestors = @($ancestors.ToArray())
}
if ($selfStat.index -ge 0) { $out['siblingIndex'] = $selfStat.index }
if ($selfStat.count -ge 0) { $out['siblingCount'] = $selfStat.count }
if ($ownRoot -ne [IntPtr]::Zero) { $out['rootHwnd'] = [string]([long]$ownRoot) }
if ($topRoot -ne [IntPtr]::Zero) {
    $out['topHwnd'] = [string]([long]$topRoot)
    $out['topProcessId'] = $topPidInt
    $out['topProcessName'] = $topName
    $out['topWindowClass'] = [string]$topClass
}
if ($occlKnown) { $out['covered'] = $covered }
if ($ExpectRoot -gt 0) {
    $out['expectRoot'] = [string]$ExpectRoot
    $out['expectAlive'] = $expectAlive
    if ($null -ne $expectRect) { $out['expectRect'] = $expectRect }
}

if ($DpiProbeOnly) {
    Write-Output (@{ dpiAware = $true; point = $out.point; monitor = $out.monitor } | ConvertTo-Json -Compress)
    return
}

Write-Output ($out | ConvertTo-Json -Compress -Depth 6)
