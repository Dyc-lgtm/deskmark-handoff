# pixowner.ps1 -- for each screen point, ask Win32 directly who owns the pixel (WindowFromPoint +
# RealChildWindowFromPoint), and dump that window's class/process/ex-style. This separates two very different
# failures: "some other app really covers these pixels" versus "my UIA probe picked the wrong element".
# Usage: powershell -File tests/fixtures/pixowner.ps1 -PointsFile p.json -OutFile out.json
# Encoding rule (DM-011): UTF-8 BOM + CRLF + pure ASCII.
[CmdletBinding()]
param(
    [string]$PointsFile = '',
    [string]$OutFile = ''
)

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)

if (-not ('DmkPix' -as [type])) {
Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Runtime.InteropServices;

public static class DmkPix
{
    [DllImport("user32.dll")] static extern IntPtr WindowFromPoint(POINT p);
    [DllImport("user32.dll")] static extern IntPtr ChildWindowFromPointEx(IntPtr parent, POINT p, uint flags);
    [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr h, uint flags);
    [DllImport("user32.dll")] static extern int GetWindowLong(IntPtr h, int idx);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, System.Text.StringBuilder s, int max);
    [StructLayout(LayoutKind.Sequential)] public struct POINT { public int X; public int Y; }

    [StructLayout(LayoutKind.Sequential)] public struct Rect { public int L; public int T; public int R; public int B; }
    [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out Rect r);

    public class Row
    {
        public string point = "";
        public string hwnd = "";
        public string root = "";
        public string child = "";
        public string proc = "";
        public string cls = "";
        public string rect = "";
        public int topmost = 0;
        public int exStyle = 0;
        public int pid = 0;
    }

    public static List<Row> Ask(List<int[]> pts)
    {
        SetProcessDPIAware();
        List<Row> rows = new List<Row>();
        foreach (int[] p in pts)
        {
            Row row = new Row();
            row.point = p[0] + "," + p[1];
            try
            {
                POINT pt = new POINT(); pt.X = p[0]; pt.Y = p[1];
                IntPtr h = WindowFromPoint(pt);
                row.hwnd = ((long)h).ToString();
                if (h != IntPtr.Zero)
                {
                    IntPtr root = GetAncestor(h, 2);          // GA_ROOT
                    row.root = ((long)root).ToString();
                    IntPtr kid = ChildWindowFromPointEx(root, pt, 0x4);   // CWP_SKIPINVISIBLE
                    row.child = ((long)kid).ToString();
                    uint pid;
                    GetWindowThreadProcessId(root, out pid);
                    row.pid = (int)pid;
                    try { row.proc = Process.GetProcessById((int)pid).ProcessName; } catch (Exception) { row.proc = "?"; }
                    System.Text.StringBuilder sb = new System.Text.StringBuilder(256);
                    GetClassName(root, sb, 256);
                    row.cls = sb.ToString();
                    Rect r;
                    if (GetWindowRect(root, out r)) row.rect = r.L + "," + r.T + "," + (r.R - r.L) + "x" + (r.B - r.T);
                    row.exStyle = GetWindowLong(root, -20);
                    row.topmost = (row.exStyle & 0x8) != 0 ? 1 : 0;
                }
            }
            catch (Exception e) { row.proc = "ERR " + e.GetType().Name; }
            rows.Add(row);
        }
        return rows;
    }

    [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
}
'@
}

$pts = ConvertFrom-Json -InputObject (Get-Content -LiteralPath $PointsFile -Raw -Encoding UTF8)
$list = New-Object System.Collections.Generic.List[int[]]
foreach ($p in $pts) {
    $arr = @(([int]$p.x), ([int]$p.y))
    $list.Add($arr)
}
$rows = [DmkPix]::Ask($list)
$out = @($rows | ForEach-Object {
    [ordered]@{
        point = $_.point; hwnd = $_.hwnd; root = $_.root; child = $_.child; proc = $_.proc
        class = $_.cls; rect = $_.rect; pid = $_.pid; topmost = [bool]$_.topmost; exStyle = ('0x{0:X8}' -f $_.exStyle)
    }
})
$json = [ordered]@{ rows = $out } | ConvertTo-Json -Depth 5
if ($OutFile) { Set-Content -LiteralPath $OutFile -Value $json -Encoding UTF8 } else { [Console]::WriteLine($json) }
