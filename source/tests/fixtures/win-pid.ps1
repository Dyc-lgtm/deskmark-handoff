# win-pid.ps1 -- map a window handle to its owning process id (find-window.ps1 does not report pid).
# Used by tests/exp-h3-title.cjs to hand picker/provenance.ps1 a -TargetPid it actually owns.
# Encoding rule (DM-011): UTF-8 BOM + CRLF + pure ASCII.
[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)][long]$Handle
)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
if (-not ('DmkPid' -as [type])) {
    Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
using System.Text;
public static class DmkPid {
    [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
    [DllImport("user32.dll")] public static extern int GetWindowText(IntPtr h, StringBuilder sb, int max);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetClassName(IntPtr h, StringBuilder sb, int max);
}
'@
}
$h = [IntPtr][long]$Handle
$pid2 = [uint32]0
[void][DmkPid]::GetWindowThreadProcessId($h, [ref]$pid2)
$sb = New-Object System.Text.StringBuilder 512
[void][DmkPid]::GetWindowText($h, $sb, 512)
$cn = New-Object System.Text.StringBuilder 256
[void][DmkPid]::GetClassName($h, $cn, 256)
Write-Output ([ordered]@{ hwnd = [string]$Handle; pid = [string]$pid2; title = $sb.ToString(); cls = $cn.ToString() } | ConvertTo-Json -Compress -Depth 4)
