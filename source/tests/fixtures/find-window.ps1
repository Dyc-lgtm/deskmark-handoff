# find-window.ps1 -- list top-level windows whose title matches, so a live test can prove the pick layer
# is both gone afterwards AND really covering the screen while it is up. The rect comes from GetWindowRect
# (the shell's own view), not from what the layer self-reports -- otherwise a 513x260 box would certify itself.
# Used by tests/live-overlay.cjs. Encoding rule (DM-011): UTF-8 BOM + CRLF + pure ASCII.
[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)][string]$Title,
    # Notepad/Explorer decorate the caption ("name.txt - Notepad"), so exact match misses them.
    [switch]$Contains
)

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)

Add-Type -AssemblyName System.Windows.Forms

if (-not ('DeskMarkEnum' -as [type])) {
    Add-Type -TypeDefinition @'
using System;
using System.Text;
using System.Runtime.InteropServices;
public static class DeskMarkEnum {
    public delegate bool EnumProc(IntPtr h, IntPtr l);
    [StructLayout(LayoutKind.Sequential)] public struct RECT { public int L; public int T; public int R; public int B; }
    [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
    [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc cb, IntPtr l);
    [DllImport("user32.dll")] public static extern int GetWindowText(IntPtr h, StringBuilder sb, int max);
    [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
    [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
    [DllImport("user32.dll")] public static extern int GetWindowLong(IntPtr h, int index);
}
'@
}
# Without this, Screen.Bounds and GetWindowRect come back in the virtualized (scaled) coordinate space.
[void][DeskMarkEnum]::SetProcessDPIAware()

$found = New-Object System.Collections.ArrayList
$cb = [DeskMarkEnum+EnumProc] {
    param($h, $l)
    $sb = New-Object System.Text.StringBuilder 256
    [void][DeskMarkEnum]::GetWindowText($h, $sb, $sb.Capacity)
    $cap = [string]$sb.ToString()
    $hit = if ($Contains) { $cap.IndexOf($Title, [System.StringComparison]::OrdinalIgnoreCase) -ge 0 } else { $cap -eq $Title }
    if ($hit) {
        $rc = New-Object DeskMarkEnum+RECT
        [void][DeskMarkEnum]::GetWindowRect($h, [ref]$rc)
        $w = [int]($rc.R - $rc.L)
        $h2 = [int]($rc.B - $rc.T)
        # ex = GWL_EXSTYLE, so a test can prove a helper window is click-through instead of trusting a comment.
        $ex = [DeskMarkEnum]::GetWindowLong($h, -20)
        if ($w -gt 0 -and $h2 -gt 0) {
            [void]$found.Add([ordered]@{
                    hwnd = [string]([long]$h)
                    t = $cap
                    visible = [bool][DeskMarkEnum]::IsWindowVisible($h)
                    ex = ('0x{0:X8}' -f $ex)
                    x = [int]$rc.L
                    y = [int]$rc.T
                    w = $w
                    h = $h2
                })
        }
    }
    return $true
}
[void][DeskMarkEnum]::EnumWindows($cb, [IntPtr]::Zero)

$vs = [System.Windows.Forms.SystemInformation]::VirtualScreen
$prim = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
Write-Output (@{
    title    = $Title
    count    = [int]$found.Count
    hwnds    = @($found | ForEach-Object { $_.hwnd })
    windows  = @($found.ToArray())
    virtual  = [ordered]@{ x = [int]$vs.X; y = [int]$vs.Y; w = [int]$vs.Width; h = [int]$vs.Height }
    primary  = [ordered]@{ x = [int]$prim.X; y = [int]$prim.Y; w = [int]$prim.Width; h = [int]$prim.Height }
} | ConvertTo-Json -Compress -Depth 5)
