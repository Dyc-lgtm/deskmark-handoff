# url-scope.ps1 -- R2-3 leg: read the address-bar URL by scoping UIA to ONE target window (never from the
# desktop root), and report how long that took. Gemini's claim is that a scoped address-bar ValuePattern
# read beats title-derived provenance. The measurement is deliberately separated from the product path
# (picker/provenance.ps1) so the numbers are comparable and neither one pollutes the other.
# Encoding rule (DM-011): UTF-8 BOM + CRLF + pure ASCII.
[CmdletBinding()]
param(
    [long]$Hwnd = 0,
    [int]$MaxNodes = 4000,
    [int]$ValueMaxChars = 2048,
    [string]$Label = ''
)

[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$ErrorActionPreference = 'Stop'

Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
Add-Type -AssemblyName WindowsBase

# PS 5.1 quirk: -AssemblyName loads the assemblies but does NOT hand them to the inline C# compiler, so
# `using System.Windows.Automation;` fails to compile without -ReferencedAssemblies (R2-3 first run: 10/10 legs dead).
Add-Type -ReferencedAssemblies @('UIAutomationClient', 'UIAutomationTypes', 'WindowsBase', 'System') -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Windows.Automation;

public static class DmkUrl
{
    [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);

    public static string ProcName(IntPtr h)
    {
        try
        {
            uint pid;
            GetWindowThreadProcessId(h, out pid);
            return pid == 0 ? string.Empty : Process.GetProcessById((int)pid).ProcessName;
        }
        catch (Exception) { return string.Empty; }
    }

    public static long Pid(IntPtr h)
    {
        uint pid;
        try { GetWindowThreadProcessId(h, out pid); } catch (Exception) { pid = 0; }
        return pid;
    }

    // Bounded breadth-first walk over the CONTROL view, starting at the target window's own element.
    // Walking from the desktop root would make the cost depend on how many unrelated windows are open,
    // which is exactly the anti-pattern this experiment is meant to expose.
    public static List<AutomationElement> Edits(AutomationElement root, int cap, out int visited)
    {
        visited = 0;
        List<AutomationElement> hits = new List<AutomationElement>();
        Queue<AutomationElement> q = new Queue<AutomationElement>();
        q.Enqueue(root);
        while (q.Count > 0 && visited < cap)
        {
            AutomationElement cur = q.Dequeue();
            visited += 1;
            try
            {
                AutomationElement child = TreeWalker.ControlViewWalker.GetFirstChild(cur);
                while (child != null)
                {
                    try
                    {
                        if (child.Current.ControlType == ControlType.Edit) hits.Add(child);
                    }
                    catch (Exception) { }
                    q.Enqueue(child);
                    child = TreeWalker.ControlViewWalker.GetNextSibling(child);
                }
            }
            catch (Exception) { }
        }
        return hits;
    }

    public static string Value(AutomationElement el, int cap)
    {
        try
        {
            object pat;
            if (!el.TryGetCurrentPattern(ValuePattern.Pattern, out pat)) return null;
            ValuePattern vp = (ValuePattern)pat;
            string v = vp.Current.Value;
            if (v == null) return string.Empty;
            // The cap must stay visible to the caller: a truncated value would look like a wrong URL.
            return v.Length > cap ? v.Substring(0, cap) : v;
        }
        catch (Exception) { return null; }
    }

    public static string Describe(AutomationElement el)
    {
        try
        {
            return el.Current.ControlType.ProgrammaticName + "|" + el.Current.AutomationId + "|" +
                   el.Current.ClassName + "|" + (el.Current.Name == null ? "" : el.Current.Name.Substring(0, Math.Min(40, el.Current.Name.Length)));
        }
        catch (Exception e) { return "E_DESC " + e.GetType().Name; }
    }
}
'@

$sw = [Diagnostics.Stopwatch]::StartNew()
$h = [IntPtr]$Hwnd
$out = [ordered]@{
    label = $Label
    hwnd = $Hwnd
    proc = [DmkUrl]::ProcName($h)
    pid = [DmkUrl]::Pid($h)
    root_title = ''
    ms_total = $null
    url = ''
    url_len = 0
    truncated = $false
    picked = ''
    pick_rank = 0
    edits = 0
    visited = 0
    edit_desc = @()
    error = ''
}

try {
    $root = [System.Windows.Automation.AutomationElement]::FromHandle($h)
    $out.root_title = [string]$root.Current.Name
    $edits = $null
    $visited = 0
    $edits = [DmkUrl]::Edits($root, $MaxNodes, [ref] $visited)
    $out.edits = $edits.Count
    $out.visited = [int]$visited
    $best = $null
    $bestRank = 0
    foreach ($e in $edits) {
        $desc = [DmkUrl]::Describe($e)
        if ($out.edit_desc.Count -lt 12) { $out.edit_desc += $desc }
        $v = [DmkUrl]::Value($e, $ValueMaxChars)
        if ([string]::IsNullOrEmpty($v)) { continue }
        $low = $desc.ToLowerInvariant()
        # Rank by how confidently the node IS the address bar, so a search box inside the page cannot win
        # just because it was reached first.
        $rank = 0
        if ($low -match 'addressbar|omnibox|chrome_addressbar') { $rank = 4 }
        elseif ($low -match 'address') { $rank = 3 }
        elseif ($v -match '^(https?|file|about|data|blob|chrome|edge)://|^about:|^file:') { $rank = 2 }
        elseif ($v -match '\.') { $rank = 1 }
        if ($rank -gt $bestRank) { $bestRank = $rank; $best = $e; $out.url = $v; $out.picked = $desc
            # A capped read must be visible in the record, otherwise a long URL looks like a wrong one.
            $out.url_len = $v.Length; $out.truncated = ($v.Length -ge $ValueMaxChars) }
    }
    $out.pick_rank = $bestRank
    $out.ms_total = [math]::Round($sw.Elapsed.TotalMilliseconds, 1)
} catch {
    $out.error = '' + $_.Exception.GetType().Name + ': ' + $_.Exception.Message
    $out.ms_total = [math]::Round($sw.Elapsed.TotalMilliseconds, 1)
}

[Console]::WriteLine($(ConvertTo-Json -InputObject $out -Compress -Depth 6))
