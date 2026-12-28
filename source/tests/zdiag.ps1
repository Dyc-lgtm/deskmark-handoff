# zdiag.ps1 -- does our OWN sandbox window actually hold the topmost band when a neighbour steals the
# foreground? Framing matters: exp-r26 lost 14/15 points in pass 2 with "top=Capy/Qoder", which I had
# blamed on a resident always-on-top app. A z-order scan (2026-12-28) showed the neighbours are all
# PLAIN band windows -- so either my 150ms self-raise is not firing, or it fires and loses.
# This measures which one, using only windows this script spawns itself (no user app is raised or moved).
# Contention is generated locally: a second copy of the same fixture at the same geometry with
# -RaiseMs 0. It is the most recently shown window, so if the first copy's topmost assertion holds,
# the point still belongs to it.
# Repro: powershell -NoProfile -ExecutionPolicy Bypass -File tests/zdiag.ps1
param(
    [int]$X = 1588,
    [int]$Y = 263,
    [int]$StepMs = 500,
    [int]$ThiefRaiseMs = 150,
    [string]$Modes = 'f,g0,g40,g150',
    [int]$PerMode = 3,
    [int]$Rounds = 3
)

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
$PS = '<windir>\System32\WindowsPowerShell\v1.0\powershell.exe'
$root = Split-Path -Parent $PSScriptRoot
$fix = Join-Path $root 'tests\fixtures\wpf-form.ps1'
$probe = Join-Path $root 'picker\uia-probe.ps1'
$out = Join-Path $root 'var\out\zdiag'
New-Item -ItemType Directory -Force -Path $out | Out-Null

$src = @'
using System;
using System.Text;
using System.Runtime.InteropServices;
public class WinQ {
  [DllImport("user32.dll")] public static extern IntPtr WindowFromPoint(POINT p);
  [DllImport("user32.dll")] public static extern IntPtr GetAncestor(IntPtr h, uint f);
  [DllImport("user32.dll")] public static extern int GetWindowLong(IntPtr h, int i);
  [DllImport("user32.dll")] public static extern int GetClassName(IntPtr h, StringBuilder s, int m);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [StructLayout(LayoutKind.Sequential)] public struct POINT { public int x; public int y; }
  public static string At(int x, int y) {
    POINT p = new POINT(); p.x = x; p.y = y;
    IntPtr w = WindowFromPoint(p);
    if (w == IntPtr.Zero) return "0|none|-|-";
    IntPtr r = GetAncestor(w, 2);
    if (r == IntPtr.Zero) r = w;
    uint pid = 0; GetWindowThreadProcessId(r, out pid);
    string pn = "?";
    try { pn = System.Diagnostics.Process.GetProcessById((int)pid).ProcessName; } catch {}
    StringBuilder cl = new StringBuilder(200); GetClassName(r, cl, 200);
    int ex = GetWindowLong(r, -20);
    return ((long)r).ToString() + "|" + pn + "|" + cl.ToString() + "|" + (((ex & 8) != 0) ? "TOP" : "no");
  }
  public static int TopBit(long h) { return (GetWindowLong(new IntPtr(h), -20) & 8); }
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int l, t, r, b; }
  // WS_EX_TOPMOST set does NOT mean the window is actually painted where we aim: a hidden, minimised or
  // zero-sized window keeps the style bit and loses the pixel. Report all of it, not just the bit.
  public static string State(long h, int x, int y) {
    IntPtr w = new IntPtr(h);
    if (!IsWindow(w)) return "DEAD";
    RECT rc; bool got = GetWindowRect(w, out rc);
    int ex = GetWindowLong(w, -20);
    string vis = IsWindowVisible(w) ? "vis" : "HIDDEN";
    string min = IsIconic(w) ? " MIN" : "";
    string covers = (got && rc.l <= x && x < rc.r && rc.t <= y && y < rc.b) ? "covers" : "NOT-COVERING";
    string fg = (w == GetForegroundWindow()) ? " FG" : "";
    return vis + min + fg + " top=" + (((ex & 8) != 0) ? "1" : "0") + " rect=" + rc.l + "," + rc.t + "x" + (rc.r - rc.l) + "x" + (rc.b - rc.t) + " " + covers;
  }
  [DllImport("user32.dll")] public static extern bool IsWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr h, IntPtr a, int x, int y, int cx, int cy, uint f);
  // Two calls: -1 joins the topmost band, 0 moves to the head of the band we are already in.
  public static int RaiseTop(long h) {
    IntPtr w = new IntPtr(h);
    bool a = SetWindowPos(w, new IntPtr(-1), 0, 0, 0, 0, 0x0043);
    bool b = SetWindowPos(w, new IntPtr(0), 0, 0, 0, 0, 0x0043);
    return (a ? 1 : 0) | (b ? 2 : 0);
  }
}
'@
Add-Type -TypeDefinition $src

function Start-Sandbox([string]$name, [int]$raiseMs) {
    $done = Join-Path $out ($name + '.done.flag')
    $cmdf = Join-Path $out ($name + '.cmd')
    $infoFile = Join-Path $out ($name + '.json')
    Remove-Item -Force -ErrorAction SilentlyContinue $done, $cmdf
    Set-Content -LiteralPath $infoFile -Value '' -Encoding ASCII
    $p = Start-Process -FilePath $PS -WindowStyle Hidden -PassThru `
        -ArgumentList @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', $fix,
            '-DoneFile', $done, '-CmdFile', $cmdf, '-TimeoutMs', '90000',
            '-Left', '880', '-Top', '120', '-Width', '780', '-Height', '560',
            '-Title', ('zdiag' + $name), '-RaiseMs', [string]$raiseMs) `
        -RedirectStandardOutput $infoFile
    $h = 0
    for ($i = 0; $i -lt 60 -and $h -eq 0; $i += 1) {
        Start-Sleep -Milliseconds 300
        $line = ''
        try { $line = ((Get-Content -LiteralPath $infoFile -Raw) -split "`r?`n" | Where-Object { $_.Trim().StartsWith('{') } | Select-Object -Last 1) } catch { $line = '' }
        if ($line) {
            $j = $line | ConvertFrom-Json
            if ($j.handle) { $h = [long]$j.handle }
        }
    }
    return [pscustomobject]@{ name = $name; proc = $p; done = $done; handle = $h }
}

function Stop-Sandbox($s) {
    if ($s) {
        try { Set-Content -LiteralPath $s.done -Value 'quit' -Encoding ASCII } catch { }
        Start-Sleep -Milliseconds 400
        try { if (-not $s.proc.HasExited) { Stop-Process -Id $s.proc.Id -Force } } catch { }
    }
}

function Probe-Once($expect) {
    $sw = [System.Diagnostics.Stopwatch]::StartNew()
    $lines = & $probe -X $X -Y $Y -ExpectRoot $expect
    $sw.Stop()
    $keep = @($lines | Where-Object { ($_ -is [string]) -and ($_.Trim().Length -gt 0) })
    if ($keep.Count -eq 0) { return [pscustomobject]@{ ms = [math]::Round($sw.Elapsed.TotalMilliseconds, 0); owner = 'EMPTY'; root = ''; ct = ''; aid = '' } }
    $j = [string]$keep[($keep.Count - 1)] | ConvertFrom-Json
    $tag = 'OTHER'
    if ([long]$j.rootHwnd -eq $expect) { $tag = 'MINE' }
    return [pscustomobject]@{
        ms = [math]::Round($sw.Elapsed.TotalMilliseconds, 0)
        owner = ($tag + '/' + $j.topProcessName)
        root = [string]$j.rootHwnd
        ct = [string]$j.controlType
        aid = [string]$j.automationId
    }
}

Write-Output ('point ' + $X + ',' + $Y + '  (own windows only; nothing belonging to the user is touched)')
$A = Start-Sandbox 'a' 150
if (-not $A.handle) { Write-Output 'E_NO_HANDLE'; exit 2 }
Write-Output ('sandbox A handle=' + $A.handle + ' pid=' + $A.proc.Id)

function Round([string]$phase, [int]$n, [long]$thief) {
    for ($i = 1; $i -le $n; $i += 1) {
        $bit = [WinQ]::TopBit($A.handle)
        $hit = [WinQ]::At($X, $Y)
        $pr = Probe-Once $A.handle
        $who = ($hit -split '\|')[1]
        $tag = 'other'
        if ($pr.owner.StartsWith('MINE')) { $tag = 'MINE ' }
        elseif ($thief -gt 0 -and [string]$thief -eq ($hit -split '\|')[0]) { $tag = 'THIEF' }
        Write-Output ('  ' + $phase + ' ' + $i + '  A=' + [WinQ]::State($A.handle, $X, $Y) + '  at-point=' + $who + '/' + ($hit -split '\|')[3] + '  probe=' + $tag + ' ' + $pr.owner + ' root=' + $pr.root + ' aid=' + $pr.aid + ' ct=' + $pr.ct + ' ms=' + $pr.ms)
        Start-Sleep -Milliseconds $StepMs
    }
}

# A/B: with a competitor that also pins itself topmost every 150ms, which raise timing actually owns the
# pixel at the sampling instant? Modes are interleaved so the neighbour's phase is sampled evenly.
function Phase-Raise([string]$mode, [int]$n, $tally) {
    $gap = -1
    if ($mode -eq 'g0') { $gap = 0 } elseif ($mode -eq 'g40') { $gap = 40 } elseif ($mode -eq 'g150') { $gap = 150 }
    for ($i = 1; $i -le $n; $i += 1) {
        if ($gap -ge 0) {
            [void][WinQ]::RaiseTop($A.handle)
            if ($gap -gt 0) { Start-Sleep -Milliseconds $gap }
        }
        $pr = Probe-Once $A.handle
        $ok = $pr.owner.StartsWith('MINE')
        $st = [WinQ]::State($A.handle, $X, $Y)
        $tally['n:' + $mode] = [int]$tally['n:' + $mode] + 1
        if ($ok) { $tally[$mode] = [int]$tally[$mode] + 1 }
        Write-Output ('    ' + $mode.PadRight(5) + $i + '  ' + $(if ($ok) { 'MINE ' } else { 'LOST ' }) + $pr.owner + ' root=' + $pr.root + ' ms=' + $pr.ms + ' A=' + $st + ' at=' + [WinQ]::At($X, $Y))
    }
}

Round 'base ' 3 0
Write-Output ('  -- thief: second own window, raiseMs=' + $ThiefRaiseMs + ' (0 = plain band, 150 = also topmost) --')
$B = Start-Sandbox 'b' $ThiefRaiseMs
Write-Output ('sandbox B handle=' + $B.handle)
$modeList = $Modes -split ','
$tally = @{}
foreach ($k in 1..$Rounds) {
    Write-Output ('  block ' + $k)
    foreach ($m in $modeList) { Phase-Raise $m $PerMode $tally }
}
Stop-Sandbox $B
Round 'after' 2 0
Stop-Sandbox $A
Write-Output '=== 归我率（谁在采样那一刻真的在最顶）==='
foreach ($m in $modeList) {
    $n = [int]$tally['n:' + $m]
    Write-Output ('  ' + $m.PadRight(5) + [int]$tally[$m] + '/' + $n + $(if ($n) { ' = ' + [math]::Round(100 * [int]$tally[$m] / $n) + '%' } else { ' = 没测到' }))
}
Write-Output 'done'
