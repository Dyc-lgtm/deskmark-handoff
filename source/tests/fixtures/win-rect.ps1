# win-rect.ps1 -- independent Win32 read-back for live experiments (no UIA involved).
# Why this exists: (1) perturbations (move/resize) must prove they took effect, otherwise
# "identity unchanged" is a vacuous pass; (2) the picker's windowTitle/ancestors come from UIA,
# so WindowFromPoint -> GetAncestor(GA_ROOT) -> GetWindowText is the control group for H-2/H-3.
# Output is one line: "l,t,w,h|selfTitle|rootHwnd|rootTitle" (rect empty in -X/-Y mode).
# Encoding rule (DM-011): UTF-8 BOM + CRLF + pure ASCII.
[CmdletBinding()]
param(
    [long]$Handle = 0,
    [int]$X = -1,
    [int]$Y = -1
)

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)

if (-not ('DmkWin' -as [type])) {
    Add-Type -TypeDefinition @'
using System;
using System.Text;
using System.Runtime.InteropServices;
public static class DmkWin {
    [StructLayout(LayoutKind.Sequential)]
    public struct R { public int l; public int t; public int r; public int b; }
    [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out R r);
    [DllImport("user32.dll")] public static extern IntPtr WindowFromPoint(POINT p);
    [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
    [DllImport("user32.dll")] public static extern IntPtr GetAncestor(IntPtr h, uint flags);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    public static extern int GetWindowTextW(IntPtr h, StringBuilder s, int max);
    [StructLayout(LayoutKind.Sequential)]
    public struct POINT { public int x; public int y; }
    public static string Desc(IntPtr h) {
        R x;
        string rect = "";
        if (GetWindowRect(h, out x)) { rect = x.l + "," + x.t + "," + (x.r - x.l) + "," + (x.b - x.t); }
        StringBuilder sb = new StringBuilder(512);
        GetWindowTextW(h, sb, sb.Capacity);
        IntPtr root = GetAncestor(h, 2); // GA_ROOT
        StringBuilder rb = new StringBuilder(512);
        GetWindowTextW(root, rb, rb.Capacity);
        return rect + "|" + sb.ToString() + "|" + root.ToInt64() + "|" + rb.ToString();
    }
    public static string FromPoint(int px, int py) {
        POINT p = new POINT(); p.x = px; p.y = py;
        IntPtr h = WindowFromPoint(p);
        return h.ToInt64() + "|POINT";
    }
}
'@
}

[void][DmkWin]::SetProcessDPIAware()
if ($X -ge 0 -and $Y -ge 0) {
    $h = [DmkWin]::FromPoint($X, $Y).Split('|')[0]
    Write-Output (([DmkWin]::Desc([IntPtr][long]$h)))
} elseif ($Handle -ne 0) {
    Write-Output ([DmkWin]::Desc([IntPtr][long]$Handle))
} else {
    Write-Output 'E_ARGS pass -Handle or -X/-Y'
    exit 2
}
