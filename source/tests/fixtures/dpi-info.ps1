# dpi-info.ps1 -- read the two DPI sources the product uses, side by side, plus the monitor map.
# Experiment leg for H-4: picker/uia-probe.ps1 takes the system DPI (Graphics.FromHwnd(0)),
# picker/capture.ps1 takes per-monitor DPI (GetDpiForMonitor). This tells us whether this machine
# can even produce a divergence, or whether H-4 stays a source-level finding ("not measured live").
# Encoding rule (DM-011): UTF-8 BOM + CRLF + pure ASCII.
[CmdletBinding()]
param(
    # With -Aware the process declares itself DPI-aware before measuring. Without it, PS 5.1 runs
    # DPI-unaware and every coordinate/dpi read comes back virtualised (125% desktop looks like 96dpi),
    # which is exactly the divergence H-4 is about. Keep both so one leg shows both sides.
    [switch]$Aware
)

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing

if (-not ('DmkDpi' -as [type])) {
    Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class DmkDpi {
    [StructLayout(LayoutKind.Sequential)]
    public struct PT { public int x; public int y; }
    [DllImport("user32.dll")] public static extern IntPtr MonitorFromPoint(PT p, uint flags);
    [DllImport("shcore.dll")] public static extern int GetDpiForMonitor(IntPtr m, int t, out int dx, out int dy);
    [DllImport("user32.dll")] public static extern IntPtr GetDesktopWindow();
    [DllImport("user32.dll")] public static extern uint GetDpiForWindow(IntPtr h);
    [DllImport("shcore.dll")] public static extern int GetProcessDpiAwareness(IntPtr h, out int a);
    [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
    [DllImport("kernel32.dll")] public static extern IntPtr GetCurrentProcess();
    public static string Monitor(IntPtr hwnd) {
        IntPtr m = MonitorFromPoint(new PT(), 1); // MONITOR_DEFAULTTONEAREST
        int dx = 0, dy = 0;
        int rc = GetDpiForMonitor(m, 0, out dx, out dy); // MDT_EFFECTIVE_DPI
        return rc + ":" + dx + "x" + dy;
    }
    public static int WindowDpi() { return (int)GetDpiForWindow(GetDesktopWindow()); }
    public static string Awareness() {
        int a = -9;
        // GetProcessDpiAwareness takes a PROCESS handle; the desktop window handle made it return -1
        // forever, which read like "awareness unknown" instead of "this process is unaware".
        GetProcessDpiAwareness(GetCurrentProcess(), out a);
        return "" + a;
    }
}
'@
}

if ($Aware) { [void][DmkDpi]::SetProcessDPIAware() }
$sysGfx = (New-Object System.Drawing.Bitmap 1,1)
$gfx = [System.Drawing.Graphics]::FromImage($sysGfx)
$fromHwnd0 = ([System.Drawing.Graphics]::FromHwnd([IntPtr]::Zero)).DpiX

$monitors = @()
foreach ($s in [System.Windows.Forms.Screen]::AllScreens) {
    # The P/Invoke takes our own POINT struct, not System.Drawing.Point (PS 5.1 will not bind it).
    $pt = New-Object DmkDpi+PT
    $pt.x = [int]($s.Bounds.X + 5)
    $pt.y = [int]($s.Bounds.Y + 5)
    $h = [DmkDpi]::MonitorFromPoint($pt, 1)
    $dx = 0; $dy = 0
    [void][DmkDpi]::GetDpiForMonitor($h, 0, [ref]$dx, [ref]$dy)
    $monitors += [ordered]@{
        name = $s.DeviceName
        primary = $s.Primary
        bounds = $s.Bounds.X.ToString() + ',' + $s.Bounds.Y.ToString() + ',' + $s.Bounds.Width.ToString() + 'x' + $s.Bounds.Height.ToString()
        work = $s.WorkingArea.Width.ToString() + 'x' + $s.WorkingArea.Height.ToString()
        dpiX = $dx
        dpiY = $dy
        scale = [Math]::Round($dx / 96.0, 4)
    }
}

$out = [ordered]@{
    monitorCount = $monitors.Count
    monitors = $monitors
    probeScaleSource_dpiX = [Math]::Round($fromHwnd0 / 96.0, 4)
    probeScaleSource_rawDpi = [int]$fromHwnd0
    captureScaleSource_primaryMonitor = $monitors[0].scale
    dpiForDesktopWindow = [DmkDpi]::WindowDpi()
    gfxFromImageDpiX = [int]$gfx.DpiX
    processAwareness_self = [DmkDpi]::Awareness()
    awareSwitch = [bool]$Aware
    divergence = [Math]::Abs([double]$fromHwnd0 / 96.0 - [double]$monitors[0].scale)
}
Write-Output ($out | ConvertTo-Json -Compress -Depth 6)
