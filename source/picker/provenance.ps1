[CmdletBinding()]
param(
  [int]$TargetPid = 0,
  [string]$Title = '',
  [string]$Value = '',
  [string]$WindowClass = ''
)

# DeskMark door-plate probe: what process owns this element, and which files/URLs can be
# mined out of the strings we can already see (window title, command line, element text).
# Zero install: PowerShell 5.1 + CIM only. Output = one compressed JSON line on stdout.
# Honesty rule (ADR-0004): anything we could not get must show up in "reasons", not be silently dropped.

$ErrorActionPreference = 'Stop'
try {
  [Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
} catch { }

$sw = [System.Diagnostics.Stopwatch]::StartNew()
$reasons = New-Object System.Collections.ArrayList
$docs = New-Object System.Collections.ArrayList
$seen = @{}

function Cut([string]$s, [int]$n) {
  if ($null -eq $s) { return '' }
  $t = $s.Trim()
  if ($t.Length -le $n) { return $t }
  return $t.Substring(0, $n)
}

function AddReason([string]$r) {
  if ($reasons.Count -ge 8) { return }
  $t = Cut $r 300
  if ($t -eq '') { return }
  [void]$reasons.Add($t)
}

$EXT = 'md|markdown|json|jsonc|cjs|mjs|js|jsx|ts|tsx|py|ps1|psm1|sh|bash|bat|cmd|txt|log|csv|tsv|yaml|yml|toml|ini|cfg|conf|env.local|xml|html|htm|css|scss|less|sql|go|rs|c|h|hpp|cpp|java|kt|php|rb|vue|svelte|lock'
# A drive-letter path is the reliable one; POSIX-ish paths are noisy, so they need two segments.
$RE_WIN = '[A-Za-z]:[\\/][^\s"''<>|*?]*\.(?:' + $EXT + ')(?::\d{1,7}){0,2}'
$RE_POSIX = '(?:/[\w.\-]+){2,}\.(?:' + $EXT + ')(?::\d{1,7}){0,2}'
$RE_URL = 'https?://[^\s"''<>]+'

function MinePaths([string]$text, [string]$via) {
  if ([string]::IsNullOrWhiteSpace($text)) { return }
  $found = @()
  $found += [regex]::Matches($text, $RE_WIN)
  $found += [regex]::Matches($text, $RE_POSIX)
  foreach ($m in $found) {
    if ($docs.Count -ge 12) { return }
    $raw = $m.Value
    # trailing :line:column (webpack/editor style) is intent, not part of the filename
    $line = $null
    $col = $null
    $mm = [regex]::Match($raw, '^(.*?):(\d{1,7})(?::(\d{1,7}))?$')
    $path = $raw
    if ($mm.Success) {
      $path = $mm.Groups[1].Value
      $line = [int]$mm.Groups[2].Value
      if ($mm.Groups[3].Value -ne '') { $col = [int]$mm.Groups[3].Value }
    }
    $path = $path.TrimEnd('.', ',', ';', ')', ']')
    if ($path.Length -lt 3) { continue }
    $key = $path.ToLower()
    if ($seen.ContainsKey($key)) { continue }
    $exists = $false
    try { $exists = Test-Path -LiteralPath $path } catch { $exists = $false }
    $key = $path.ToLower()
    if ($seen.ContainsKey($key)) { continue }
    $seen[$key] = $true
    $item = [ordered]@{ path = (Cut $path 500); via = $via; exists = $exists }
    if ($null -ne $line) { $item['line'] = $line }
    if ($null -ne $col) { $item['column'] = $col }
    [void]$docs.Add($item)
  }
}

$exe = ''
$cmdline = ''
$parentPid = 0
$parentName = ''
$url = ''

if ($TargetPid -le 0) {
  AddReason 'no target pid, nothing to ask the process table about'
} else {
  $proc = $null
  try {
    $proc = Get-CimInstance -ClassName Win32_Process -Filter "ProcessId=$TargetPid" -ErrorAction Stop
  } catch {
    AddReason ('process table read failed for pid ' + $TargetPid + ': ' + (Cut $_.Exception.Message 120))
  }
  if ($null -eq $proc) {
    AddReason ('pid ' + $TargetPid + ' is gone or belongs to a higher-integrity account we cannot read')
  } else {
    $exe = Cut $proc.ExecutablePath 500
    $cmdline = Cut $proc.CommandLine 2000
    $parentPid = [int]$proc.ParentProcessId
    if ($exe -eq '') { AddReason 'executable path not readable (usually means the target runs elevated)' }
    if ($cmdline -eq '') { AddReason 'command line not readable (usually means the target runs elevated)' }
    MinePaths $cmdline 'cmdline'
    if ($parentPid -gt 0) {
      try {
        $pp = Get-CimInstance -ClassName Win32_Process -Filter "ProcessId=$parentPid" -ErrorAction SilentlyContinue
        if ($null -ne $pp) { $parentName = (Cut $pp.Name 120) -replace '\.exe$', '' }
      } catch { }
      if ($parentName -eq '') { AddReason ('parent pid ' + $parentPid + ' already exited') }
    }
  }
}

MinePaths $Title 'title'
MinePaths $Value 'uia-value'

foreach ($src in @($Title, $Value, $cmdline)) {
  if ($url -ne '') { break }
  if ([string]::IsNullOrWhiteSpace($src)) { continue }
  $um = [regex]::Match($src, $RE_URL)
  if ($um.Success) { $url = Cut $um.Value 600 }
}
if ($url -eq '') { AddReason 'no http(s) URL found in the window title, command line or element text' }
if ($docs.Count -eq 0) { AddReason 'no file path found in the window title, command line or element text' }

$out = [ordered]@{ provenance = 'deskmark.provenance/1'; tookMs = [int]$sw.Elapsed.TotalMilliseconds }
if ($TargetPid -gt 0) { $out['pid'] = $TargetPid }
if ($exe -ne '') { $out['exe'] = $exe }
if ($cmdline -ne '') { $out['cmdline'] = $cmdline }
if ($parentName -ne '') { $out['parent'] = [ordered]@{ pid = $parentPid; name = $parentName } }
if ($WindowClass -ne '') { $out['windowClass'] = Cut $WindowClass 120 }
if ($Title -ne '') { $out['pageTitle'] = Cut $Title 300 }
if ($url -ne '') { $out['url'] = $url }
if ($docs.Count -gt 0) { $out['docs'] = @($docs) }
if ($reasons.Count -gt 0) { $out['reasons'] = @($reasons) }

ConvertTo-Json -InputObject $out -Compress -Depth 6
