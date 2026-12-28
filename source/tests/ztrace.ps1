# ztrace.ps1 -- read-only z-order CHAIN at one screen point, printed top -> bottom.
# Why: exp-r26 pass 1 lost 12/15 points although (a) every aimed point was inside our fixture's own reported
# rect and (b) our window carried WS_EX_TOPMOST. "Neighbour steals the pixel" is only a label, not a cause.
# This answers the narrower question: at the failing point, WHICH windows are above us and do they hold the
# topmost bit? EnumWindows walks in z-order, so the first covering window IS the one that owns the pixel.
# Nothing here raises, moves, closes or clicks any window.
# Repro: powershell -NoProfile -ExecutionPolicy Bypass -File tests/ztrace.ps1 -X 1588 -Y 298
param(
    [int]$X = 1588,
    [int]$Y = 298,
    [long]$Mine = 0,
    [switch]$SelfDpi,
    [switch]$Aware,
    [int]$PollN = 0,
    [int]$PollMs = 200
)

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)

$src = @'
using System;
using System.Text;
using System.Collections.Generic;
using System.Runtime.InteropServices;
public class ZT {
  public delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc cb, IntPtr l);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern int GetWindowLong(IntPtr h, int i);
  [DllImport("user32.dll")] public static extern int GetClassName(IntPtr h, StringBuilder s, int m);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern IntPtr WindowFromPoint(POINT p);
  [DllImport("user32.dll")] public static extern IntPtr GetAncestor(IntPtr h, uint f);
  [DllImport("user32.dll")] public static extern int GetSystemMetrics(int i);
  [DllImport("user32.dll")] public static extern IntPtr GetDC(IntPtr h);
  [DllImport("gdi32.dll")] public static extern int GetDeviceCaps(IntPtr dc, int i);
  [DllImport("user32.dll")] public static extern bool ReleaseDC(IntPtr h, IntPtr dc);
  [DllImport("user32.dll")] public static extern IntPtr GetThreadDpiAwarenessContext(IntPtr t);
  [DllImport("user32.dll")] public static extern bool IsProcessDPIAware();
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int l, t, r, b; }
  [StructLayout(LayoutKind.Sequential)] public struct POINT { public int x; public int y; }

  public static List<string> Hits = new List<string>();
  public static int PX = 0, PY = 0;

  public static string Run(int x, int y) {
    PX = x; PY = y; Hits.Clear();
    EnumProc cb = delegate(IntPtr h, IntPtr l) { Walk(h); return true; };
    EnumWindows(cb, IntPtr.Zero);
    StringBuilder sb = new StringBuilder();
    sb.AppendLine("point " + x + "," + y + "  (top -> bottom; only windows whose rect covers the point)");
    int idx = 0;
    foreach (string s in Hits) { idx += 1; sb.AppendLine("  #" + idx + "  " + s); }
    if (Hits.Count == 0) sb.AppendLine("  (none: no visible top-level window covers this point)");
    POINT p = new POINT(); p.x = x; p.y = y;
    IntPtr w = WindowFromPoint(p);
    IntPtr root = GetAncestor(w, 2);
    if (root == IntPtr.Zero) root = w;
    sb.AppendLine("  WindowFromPoint=" + ((long)w) + " root=" + ((long)root) + " " + Describe(root));
    sb.AppendLine("  foreground=" + ((long)GetForegroundWindow()));
    return sb.ToString();
  }

  private static void Walk(IntPtr h) {
    if (!IsWindowVisible(h)) return;
    RECT r;
    if (!GetWindowRect(h, out r)) return;
    if (!(r.l <= PX && PX < r.r && r.t <= PY && PY < r.b)) return;
    // zero-sized and cloaked-by-minimise windows still pass the rect test above only if the rect contains
    // the point, so no extra filter is needed here; but a 1x1 owner window is informative, keep it.
    Hits.Add(((long)h) + "  " + Describe(h));
  }

  public static string Describe(IntPtr h) {
    uint pid = 0; GetWindowThreadProcessId(h, out pid);
    string pn = "?";
    try { pn = System.Diagnostics.Process.GetProcessById((int)pid).ProcessName; } catch { }
    StringBuilder cl = new StringBuilder(300); GetClassName(h, cl, 300);
    int ex = GetWindowLong(h, -20);
    int st = GetWindowLong(h, -16);
    RECT r; GetWindowRect(h, out r);
    string band = (ex & 8) != 0 ? "TOPMOST" : "plain";
    string child = (st & 0x40000000) != 0 ? " CHILD" : "";
    string layer = (ex & 0x80000) != 0 ? " LAYERED" : ""; // WS_EX_LAYERED
    string tool = (ex & 0x80) != 0 ? " TOOLWIN" : "";     // WS_EX_TOOLWINDOW
    return pn + "/" + cl + " pid=" + pid + " " + band + child + tool + layer +
           " rect=" + r.l + "," + r.t + "x" + (r.r - r.l) + "x" + (r.b - r.t) +
           ((h == GetForegroundWindow()) ? " FG" : "");
  }

  // Coordinate-space check: if this process is DPI-virtualised, the numbers we aim with and the numbers
  // GetWindowRect returns are not the same space. SM_CXSCREEN is virtualised, GetDeviceCaps(LOGPIXELSX) is not.
  public static string State(long h, int x, int y) {
    IntPtr w = new IntPtr(h);
    if (!IsWindow(w)) return "DEAD";
    RECT rc; GetWindowRect(w, out rc);
    int ex = GetWindowLong(w, -20);
    bool cover = rc.l <= x && x < rc.r && rc.t <= y && y < rc.b;
    return (IsWindowVisible(w) ? "vis" : "HIDDEN") + (IsIconic(w) ? " MIN" : "") + (w == GetForegroundWindow() ? " FG" : "") +
      " top=" + (((ex & 8) != 0) ? 1 : 0) + " rect=" + rc.l + "," + rc.t + "x" + (rc.r - rc.l) + "x" + (rc.b - rc.t) + (cover ? " covers" : " NOT-COVERING");
  }
  [DllImport("user32.dll")] public static extern bool IsWindow(IntPtr h);

  public static string Env() {
    int sw = GetSystemMetrics(0), sh = GetSystemMetrics(1);
    IntPtr dc = GetDC(IntPtr.Zero);
    int dpi = GetDeviceCaps(dc, 88);
    int dash = GetDeviceCaps(dc, 118), dav = GetDeviceCaps(dc, 117);
    ReleaseDC(IntPtr.Zero, dc);
    long v = (long)GetThreadDpiAwarenessContext(IntPtr.Zero);
    bool procAware = IsProcessDPIAware();
    string name = v == -1 ? "UNAWARE" : v == -2 ? "SYSTEM" : v == -3 ? "PER_MONITOR" : v == -4 ? "PER_MONITOR_V2" : ("ctx=" + v);
    return "procIsDpiAware=" + procAware + "  SM_CXSCREEN=" + sw + "x" + sh + "  device=" + dash + "x" + dav + "  logpixels=" + dpi + "  threadCtx=" + name;
  }
}
'@
Add-Type -TypeDefinition $src
if ($Aware) { [void][ZT]::SetProcessDPIAware() }

Write-Output ([ZT]::Env())
Write-Output ([ZT]::Run($X, $Y))
if ($Mine -gt 0 -and $PollN -gt 0) {
    for ($i = 1; $i -le $PollN; $i += 1) {
        Write-Output ('  poll ' + $i + '  ' + [ZT]::State($Mine, $X, $Y))
        Start-Sleep -Milliseconds $PollMs
    }
}
if ($Mine -gt 0 -and $PollN -eq 0) {
    Write-Output ('mine handle ' + $Mine + ' -> ' + [ZT]::Describe([IntPtr]$Mine))
}
Write-Output 'done (read-only: nothing was raised, moved or closed)'
