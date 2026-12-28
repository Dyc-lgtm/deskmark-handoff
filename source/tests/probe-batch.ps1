# probe-batch.ps1 -- probe many screen points inside ONE PowerShell session.
# Why this exists (measured 2026-12-28 on this box): a single pick through picker/uia-probe.ps1 costs
# ~4.1s of wall time, and that is NOT the UIA query -- it is PS boot 1203ms + inline Add-Type compile
# 2427ms + UIA assembly load ~500ms. The UIA call itself is tens of ms. Reusing one session turns
# N points into one cold start plus N warm reads, which is what the live tier matrices need and is the
# evidence behind the "make the picker resident" finding.
# The probe is NOT reimplemented here: every point is handed to picker/uia-probe.ps1, so the product
# judgement path (normalizeProbe -> toTarget -> buildAnchors) stays the single source of truth.
# Encoding rule (DM-011): UTF-8 BOM + CRLF + pure ASCII.
[CmdletBinding()]
param(
    [string]$PointsFile = '',
    [string]$OutFile = '',
    [long]$RaiseHwnd = 0,
    [int]$RaiseGapMs = 40,
    [switch]$Aware,
    [switch]$Restore
)

if ($Aware) { Add-Type -MemberDefinition '[DllImport("user32.dll")] public static extern bool SetProcessDPIAware(); [DllImport("user32.dll")] public static extern int GetSystemMetrics(int i); [DllImport("user32.dll")] public static extern bool IsProcessDPIAware();' -Name DmkDpi -Namespace Win32 | Out-Null; [void][Win32.DmkDpi]::SetProcessDPIAware(); Write-Output ('dpi aware=' + [Win32.DmkDpi]::IsProcessDPIAware() + ' SM=' + [Win32.DmkDpi]::GetSystemMetrics(0) + 'x' + [Win32.DmkDpi]::GetSystemMetrics(1)) }

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)

if (-not $PointsFile -or -not $OutFile) { throw 'E_ARGS_POINTS_AND_OUT_REQUIRED' }
if (-not (Test-Path -LiteralPath $PointsFile)) { throw 'E_POINTS_FILE_NOT_FOUND' }
$probePath = Join-Path $PSScriptRoot '..'
$probePath = Join-Path $probePath 'picker'
$probePath = Join-Path $probePath 'uia-probe.ps1'
if (-not (Test-Path -LiteralPath $probePath)) { throw 'E_PROBE_NOT_FOUND' }

# Raising z-order is not part of the probes own Win32 surface, so compile it once here. Only ever
# aimed at windows the caller spawned itself -- never raise somebody elses app from a test leg.
if ($RaiseHwnd -gt 0 -and -not ('DmkRaise' -as [type])) {
    $sig = @'
[DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr h, IntPtr a, int x, int y, int cx, int cy, uint f);
[DllImport("user32.dll")] public static extern int GetWindowLong(IntPtr h, int i);
[DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
[DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
[DllImport("user32.dll")] public static extern bool IsWindow(IntPtr h);
[DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
[DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
[DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int c);
[StructLayout(LayoutKind.Sequential)] public struct RECT { public int l, t, r, b; }
// A lost pixel has two very different causes and the topmost bit cannot tell them apart: the window was
// out-raised, or the window is not on screen at that point at all (minimised rects read -32000). Record
// which one, per sample, so "neighbour stole the band" is a measurement instead of a story.
public static string State(IntPtr h, int x, int y) {
  if (!IsWindow(h)) return "DEAD";
  RECT rc;
  bool got = GetWindowRect(h, out rc);
  string vis = IsWindowVisible(h) ? "vis" : "HIDDEN";
  string min = IsIconic(h) ? " MIN" : "";
  string fg = (h == GetForegroundWindow()) ? " FG" : "";
  int ex = GetWindowLong(h, -20);
  string cover = (got && rc.l <= x && x < rc.r && rc.t <= y && y < rc.b) ? "covers" : "NOT-COVERING";
  return vis + min + fg + " top=" + (((ex & 8) != 0) ? 1 : 0) + " rect=" + rc.l + "," + rc.t + "x" + (rc.r - rc.l) + "x" + (rc.b - rc.t) + " " + cover;
}
'@
    Add-Type -MemberDefinition $sig -Name DmkRaise -Namespace Win32 | Out-Null
}

$pts = Get-Content -LiteralPath $PointsFile -Raw | ConvertFrom-Json
$rows = New-Object System.Collections.ArrayList
foreach ($p in $pts) {
    $rec = [ordered]@{ label = [string]$p.label; x = [int]$p.x; y = [int]$p.y }
    $sw = [System.Diagnostics.Stopwatch]::StartNew()
    try {
        if ($RaiseHwnd -gt 0) {
            # Two calls, not one. HWND_TOPMOST on a window that is ALREADY topmost does not re-insert it at
            # the head of the topmost band, so a neighbour that also pins itself on top keeps winning without
            # doing anything extra: r26 run8 lost 13/15 points while every row still read WS_EX_TOPMOST=8 --
            # we were inside the band but not at its head. HWND_TOP (0) re-orders within the current band.
            # IsIconic is checked FIRST: raising a window that sits minimised in the band does nothing, and the
            # lost point then looks like a neighbour won it. Restoring is only ever done on our own fixture hwnd.
            $wasMin = [Win32.DmkRaise]::IsIconic([IntPtr]$RaiseHwnd)
            $rec['wasMin'] = [bool]$wasMin
            if ($wasMin -and $Restore) { [void][Win32.DmkRaise]::ShowWindow([IntPtr]$RaiseHwnd, 9) }
            $ok1 = [Win32.DmkRaise]::SetWindowPos([IntPtr]$RaiseHwnd, [IntPtr](-1), 0, 0, 0, 0, 0x0043)
            $ok2 = [Win32.DmkRaise]::SetWindowPos([IntPtr]$RaiseHwnd, [IntPtr](0), 0, 0, 0, 0, 0x0043)
            $rec['raiseOk'] = ([bool]$ok1 -and [bool]$ok2)
            # WS_EX_TOPMOST = 0x8. Without this reading, "the leg lost the point" and "the raise never
            # applied" look identical in the log -- they need different fixes.
            $rec['topBit'] = [Win32.DmkRaise]::GetWindowLong([IntPtr]$RaiseHwnd, -20) -band 8
            $rec['winState'] = [Win32.DmkRaise]::State([IntPtr]$RaiseHwnd, [int]$p.x, [int]$p.y)
            if ($RaiseGapMs -gt 0) { Start-Sleep -Milliseconds $RaiseGapMs }
        }
        $er = 0
        if ($p.expectRoot) { $er = [long]$p.expectRoot }
        if ($er -gt 0) { $lines = & $probePath -X ([int]$p.x) -Y ([int]$p.y) -ExpectRoot $er }
        else { $lines = & $probePath -X ([int]$p.x) -Y ([int]$p.y) }
        $keep = @($lines | Where-Object { ($_ -is [string]) -and ($_.Trim().Length -gt 0) })
        if ($keep.Count -eq 0) { $rec['error'] = 'E_PROBE_EMPTY' }
        else { $rec['json'] = [string]$keep[($keep.Count - 1)] }
    } catch {
        $rec['error'] = [string]$_.Exception.Message
    }
    $sw.Stop()
    $rec['ms'] = [math]::Round($sw.Elapsed.TotalMilliseconds, 1)
    [void]$rows.Add([pscustomobject]$rec)
}

# PS 5.1 turns a one-element array into a bare object, so the reader must normalise to an array.
$payload = ConvertTo-Json -InputObject @($rows.ToArray()) -Depth 6
Set-Content -LiteralPath $OutFile -Value $payload -Encoding UTF8
Write-Output ('batch points=' + $rows.Count + ' out=' + $OutFile)
