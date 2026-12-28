param(
    [int]$OlderThanMin = 15,
    [switch]$Report
)
# Sweep OUR OWN stale fixture processes. A crashed or killed experiment run leaves its sandbox window
# on the desktop; the next run then reads that window as "a neighbour stole the top spot" and writes a
# false environmental attribution. Only powershell processes whose command line points at this repo's
# tests/fixtures are eligible, and only ones older than $OlderThanMin, so a run that is currently in
# flight is never touched. Kill nothing when -Report is passed.
$ErrorActionPreference = 'SilentlyContinue'
$pattern = 'DeskMark[/\\]tests[/\\]fixtures[/\\]'
$rows = @()
$procs = @(Get-CimInstance -ClassName Win32_Process -Filter "Name='powershell.exe'" -ErrorAction SilentlyContinue)
if ($null -eq $procs -or $procs.Count -eq 0) {
    # CIM intermittently returns nothing on this box (seen twice). Report that as "cannot see", not "none found".
    Write-Output (@{ ok = $false; error = 'E_CIM_EMPTY'; rows = @() } | ConvertTo-Json -Compress)
    exit 3
}
$now = Get-Date
foreach ($p in $procs) {
    # Never touch this sweep itself: its own -File path also contains tests\fixtures, and an earlier
    # version therefore Stop-Process'd its own PID (rc 4294967295, no JSON out). $PID is this process.
    if ($p.ProcessId -eq $PID) { continue }
    $cl = [string]$p.CommandLine
    if ($cl -notmatch $pattern) { continue }
    if ($cl -match 'sweep-stale-fixtures') { continue }
    $ageMin = -1
    if ($null -ne $p.CreationDate) { $ageMin = [math]::Round((($now - $p.CreationDate).TotalMinutes), 1) }
    $killed = $false
    if ((-not $Report) -and $ageMin -ge $OlderThanMin) {
        Stop-Process -Id $p.ProcessId -Force -ErrorAction SilentlyContinue
        $killed = $true
    }
    $rows += [pscustomobject][ordered]@{ pid = $p.ProcessId; ageMin = $ageMin; killed = $killed; tail = $cl.Substring([math]::Max(0, $cl.Length - 70)) }
}
Write-Output (@{ ok = $true; eligible = $rows.Count; olderThanMin = $OlderThanMin; rows = $rows } | ConvertTo-Json -Compress -Depth 5)
