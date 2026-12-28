# top-zorder.ps1 -- List visible top-level windows in z-order with rect/pid/topmost, so the bench can tell
# which resident overlay is stealing sample pixels (this box runs an always-on-top Electron app that sits over
# the middle of the screen). Read-only: nothing is moved, raised, or closed.
#
# Usage: powershell -File tests/fixtures/top-zorder.ps1 [-PidFilter 35688] [-OutFile var/out/z.json]
# Encoding rule (DM-011): UTF-8 BOM + CRLF + pure ASCII.
[CmdletBinding()]
param(
    [int]$PidFilter = 0,
    [string]$OutFile = '',
    [switch]$TopmostOnly
)

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)

if (-not ('DmkZ' -as [type])) {
    Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;

public static class DmkZ
{
    public struct Item
    {
        public long Hwnd;
        public int Z;
        public int Pid;
        public bool Topmost;
        public bool Visible;
        public bool Cloaked;
        public int X;
        public int Y;
        public int W;
        public int H;
        public string Title;
        public string Cls;
        public string Proc;
    }

    delegate bool EnumProc(IntPtr h, IntPtr l);

    [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc cb, IntPtr l);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
    [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out RECT r);
    [DllImport("user32.dll")] static extern int GetWindowTextLength(IntPtr h);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, System.Text.StringBuilder s, int n);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, System.Text.StringBuilder s, int n);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out int pid);
    [DllImport("user32.dll")] static extern IntPtr GetWindow(IntPtr h, uint cmd);
    [DllImport("user32.dll")] static extern bool DwmGetWindowAttribute(IntPtr h, int attr, out int val, int size);
    [DllImport("user32.dll", SetLastError = true)] static extern int GetWindowLong(IntPtr h, int idx);
    [DllImport("user32.dll")] static extern int GetSystemMetrics(int idx);
    [DllImport("user32.dll")] static extern bool SetProcessDPIAware();

    [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left; public int Top; public int Right; public int Bottom; }

    const uint GW_HWNDFIRST = 0;

    public static void BecomeDpiAware()
    {
        // Without this every rect below comes back in the virtualized (scaled-down) coordinate space while the
        // picker and every other bench leg reports physical pixels -- mixing the two makes a correctly raised
        // window look like it "lost the pixel". Same rule as find-window.ps1 and picker/uia-probe.ps1.
        SetProcessDPIAware();
    }

    public static List<Item> Scan(int pidFilter, bool topmostOnly)
    {
        BecomeDpiAware();
        finalHwnds.Clear();
        EnumWindows((h, l) => { finalHwnds.Add(h); return true; }, IntPtr.Zero);
        List<Item> r = new List<Item>();
        int z = 0;
        foreach (IntPtr h in finalHwnds)
        {
            z += 1;
            int pid = 0;
            GetWindowThreadProcessId(h, out pid);
            bool vis = IsWindowVisible(h);
            bool top = false;
            try { top = (GetWindowLong(h, -20) & 0x8) != 0; } catch (Exception) { }
            int cloaked = 0;
            try { DwmGetWindowAttribute(h, 14, out cloaked, 4); } catch (Exception) { }
            if (!vis) continue;
            if (topmostOnly && !top) continue;
            if (pidFilter != 0 && pid != pidFilter) continue;
            RECT rc;
            if (!GetWindowRect(h, out rc)) continue;
            Item it = new Item();
            it.Hwnd = h.ToInt64();
            it.Z = z;
            it.Pid = pid;
            it.Topmost = top;
            it.Visible = vis;
            it.Cloaked = cloaked != 0;
            it.X = rc.Left;
            it.Y = rc.Top;
            it.W = rc.Right - rc.Left;
            it.H = rc.Bottom - rc.Top;
            int len = GetWindowTextLength(h);
            if (len > 0)
            {
                System.Text.StringBuilder sb = new System.Text.StringBuilder(len + 2);
                GetWindowText(h, sb, sb.Capacity);
                it.Title = sb.ToString();
            }
            else { it.Title = ""; }
            System.Text.StringBuilder cb = new System.Text.StringBuilder(256);
            GetClassName(h, cb, cb.Capacity);
            it.Cls = cb.ToString();
            try { it.Proc = System.Diagnostics.Process.GetProcessById(pid).ProcessName; }
            catch (Exception) { it.Proc = "?"; }
            r.Add(it);
        }
        return r;
    }

    public static Dictionary<string, int> Screen()
    {
        Dictionary<string, int> d = new Dictionary<string, int>();
        d["w"] = GetSystemMetrics(0);
        d["h"] = GetSystemMetrics(1);
        return d;
    }

    private static List<IntPtr> finalHwnds = new List<IntPtr>();
}
'@
}

$screen = [DmkZ]::Screen()
$items = [DmkZ]::Scan($PidFilter, [bool]$TopmostOnly)
$rows = @($items | ForEach-Object {
    [ordered]@{
        z = [int]$_.Z; hwnd = [string]$_.Hwnd; pid = [int]$_.Pid; proc = [string]$_.Proc
        topmost = [bool]$_.Topmost; cloaked = [bool]$_.Cloaked
        x = [int]$_.X; y = [int]$_.Y; w = [int]$_.W; h = [int]$_.H
        title = [string]$_.Title; cls = [string]$_.Cls
    }
})
$payload = [ordered]@{ screen = $screen; count = $rows.Count; windows = $rows } | ConvertTo-Json -Depth 4
if ($OutFile) { Set-Content -LiteralPath $OutFile -Value $payload -Encoding UTF8 }
[Console]::WriteLine($payload)
