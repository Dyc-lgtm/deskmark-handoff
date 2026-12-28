# uia-extra.ps1 -- experiment probe: what else can plain UIA (no signing, no elevation) tell us
# about the element at a point, and about its immediate siblings? Used by tests/exp-h56-semantics.cjs.
# It is an experiment leg, NOT product code: picker/uia-probe.ps1 stays the shipped path.
# Encoding rule (DM-011): UTF-8 BOM + CRLF + pure ASCII.
[CmdletBinding()]
param(
    [int]$X = 0,
    [int]$Y = 0
)

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)

Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
Add-Type -AssemblyName WindowsBase

# Same as the shipped probe: coordinates are physical pixels, otherwise a scaled desktop shifts the hit.
if (-not ('DeskMarkExtraCap' -as [type])) {
    Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class DeskMarkExtraCap {
    [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
}
'@
}
[void][DeskMarkExtraCap]::SetProcessDPIAware()

function Get-Prop($e, $p) {
    try {
        $v = $e.Current.$p
        if ($null -eq $v) { return '' }
        return [string]$v
    } catch { return '' }
}

$pt = New-Object System.Windows.Point([double]$X, [double]$Y)
# WPF UIA exposes AutomationElement.FromPoint (NOT ElementFromPoint, which is the COM name);
# same call the shipped picker uses (picker/uia-probe.ps1:195), so both read the same element.
$el = [System.Windows.Automation.AutomationElement]::FromPoint($pt)
if ($null -eq $el) {
    Write-Output '{"error":"E_NO_ELEMENT"}'
    exit 0
}

$row = [ordered]@{
    x = $X
    y = $Y
    controlType = (Get-Prop $el 'ControlType')
    name = (Get-Prop $el 'Name')
    automationId = (Get-Prop $el 'AutomationId')
    className = (Get-Prop $el 'ClassName')
    helpText = (Get-Prop $el 'HelpText')
    itemStatus = (Get-Prop $el 'ItemStatus')
    localizedControlType = (Get-Prop $el 'LocalizedControlType')
    acceleratorKey = (Get-Prop $el 'AcceleratorKey')
    accessKey = (Get-Prop $el 'AccessKey')
    itemValue = ''
    labeledBy = ''
    legacyName = ''
    legacyDescription = ''
    legacyRole = ''
    legacyState = ''
    prevSiblings = @()
    nextSiblings = @()
    parentName = ''
    parentControlType = ''
}

try {
    $lb = $el.Current.LabeledBy
    if ($null -ne $lb) { $row['labeledBy'] = [string]$lb.Name }
} catch { }

$pat = $null
try {
    $vpid = [System.Windows.Automation.ValuePattern]::Pattern
    if ($el.TryGetCurrentPattern($vpid, [ref]$pat)) { $row['itemValue'] = [string]$pat.Current.Value }
} catch { }

$lp = $null
try {
    $lwid = [System.Windows.Automation.LegacyIAccessiblePattern]::Pattern
    if ($el.TryGetCurrentPattern($lwid, [ref]$lp)) {
        $row['legacyName'] = [string]$lp.Current.Name
        $row['legacyDescription'] = [string]$lp.Current.Description
        $row['legacyRole'] = [string]$lp.Current.Role
        $row['legacyState'] = [string]$lp.Current.State
    }
} catch { }

$walkSw = [System.Diagnostics.Stopwatch]::StartNew()
$walker = [System.Windows.Automation.TreeWalker]::ControlViewWalker
$prev = New-Object System.Collections.ArrayList
$next = New-Object System.Collections.ArrayList
$g = 0
$cursor = $walker.GetPreviousSibling($el)
while ($null -ne $cursor -and $prev.Count -lt 3 -and $g -lt 12) {
    $g = $g + 1
    [void]$prev.Add([ordered]@{ ct = [string]$cursor.Current.ControlType.ProgrammaticName; name = [string]$cursor.Current.Name })
    $cursor = $walker.GetPreviousSibling($cursor)
}
$g = 0
$cursor = $walker.GetNextSibling($el)
while ($null -ne $cursor -and $next.Count -lt 3 -and $g -lt 12) {
    $g = $g + 1
    [void]$next.Add([ordered]@{ ct = [string]$cursor.Current.ControlType.ProgrammaticName; name = [string]$cursor.Current.Name })
    $cursor = $walker.GetNextSibling($cursor)
}
$row['prevSiblings'] = $prev.ToArray()
$row['nextSiblings'] = $next.ToArray()
try {
    $parent = $walker.GetParent($el)
    if ($null -ne $parent) {
        $row['parentName'] = [string]$parent.Current.Name
        $row['parentControlType'] = [string]$parent.Current.ControlType.ProgrammaticName
    }
} catch { }

$row['walkerMs'] = [int]$walkSw.ElapsedMilliseconds
Write-Output ($row | ConvertTo-Json -Compress -Depth 6)
