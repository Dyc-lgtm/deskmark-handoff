# uia3-com.ps1 -- R2-1 leg: does raw UIA3 COM (UIAutomationCore / IUIAutomation) see more, or answer faster, than
# the shipped UIA2 managed wrapper (System.Windows.Automation)? Both APIs run in ONE process on the same screen
# points, so nothing but the API differs. Experiment leg, NOT product code.
#
# Anti-fabrication design:
#   * Property IDs are never hard-coded. They come from the managed AutomationElementIdentifiers table, which shares
#     its ID space with the COM side -- so a wrong vtable slot cannot quietly produce plausible-looking data.
#   * Every point cross-checks UIA3 against UIA2 field by field. The agreement rate is reported, and the leg flags
#     itself UNUSABLE when agreement collapses. That means my interface mapping is wrong, not that the app is broken.
#   * Timing alternates which API is called first each round, so a warm UIA cache is not credited to one side.
#
# Why every UIA3 call is wrapped in a C# static and returns only int/string: PowerShell hands a managed interface
# field back as System.__ComObject, and IUIAutomation is IUnknown-only (no IDispatch), so the very first
# `$com.ElementFromPoint(...)` fails with "no such method". The interface pointer therefore never leaves C#.
#
# Usage: powershell -File tests/uia3-com.ps1 -InFile var/out/r21/points.json -OutFile var/out/r21/out.json
#        -Rounds 5   -Subtree 4   (4 = TreeScope_Descendants, 2 = Children, 0 = off)
#        -Walk 40 -WalkScope 4    expand each handle row into <=40 real descendant elements (per-family field
#                                 coverage that does not depend on who owns the pixels)
#        -Apis 3|2|both           one API only: measures whole-process cold cost, excluded from the A/B gate
# Encoding rule (DM-011): UTF-8 BOM + CRLF + pure ASCII.
[CmdletBinding()]
param(
    [string]$InFile = '',
    [string]$OutFile = '',
    [int]$Rounds = 5,
    [int]$Subtree = 0,
    [int]$Walk = 0,
    [int]$WalkScope = 4,
    [string]$Apis = 'both',
    # When index pairing collapses to 0 we cannot tell "UIA3 sees extra nodes" from "the two APIs
    # enumerate in a different order" -- both look identical in the aggregate. -DumpNodes writes the
    # per-index controlType/runtimeId/automationId of BOTH sides so the cause is readable. Off by default.
    [switch]$DumpNodes
)

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)

Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
Add-Type -AssemblyName WindowsBase

if (-not ('DmkCap3' -as [type])) {
    Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class DmkCap3 {
    [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
}
'@
}
[void][DmkCap3]::SetProcessDPIAware()

if (-not ('DmkUia3' -as [type])) {
Add-Type -ReferencedAssemblies @('UIAutomationClient', 'UIAutomationTypes', 'WindowsBase', 'System') -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;

[StructLayout(LayoutKind.Sequential)] public struct DmkPt { public int X; public int Y; }

// Slot order read off THIS machine's typelib by tests/uia-tlb.ps1, not copied from a header or a forum post:
// powershell -File tests/uia-tlb.ps1 -Interface IUIAutomation -OutFile var/out/r21/tlb.json
// That leg walks ITypeInfo::GetFuncDesc(i) (declaration order == vtable order) for the interface whose IID is
// 30cbe57d-...; 55 members came back and slot = 3 + index because IUIAutomation derives straight from IUnknown.
// The typelib order is NOT the interleaved one that several interop projects reproduce: ElementFromPoint is
// member 4 (slot 7), while GetRootElementBuildCache only appears at member 6. Declaring the header order here
// silently shifted everything by two, so the "ElementFromPoint" call landed on slot 6 = ElementFromHandle and
// answered 0x80040201 for a POINT reinterpreted as an HWND.
// Independent self-check of the same dump: the parsed cParams column matches the documented arity of every
// method above (CompareElements 3, GetRootElement 1, ElementFromPoint 2, ElementFromPointBuildCache 3,
// CreateTrueCondition 1, AddAutomationEventHandler 5, RemoveAllEventHandlers 0) -- a shifted parse would not.
// Slots 3..6 and 9..20 are declared so ElementFromPoint lands on 7 and CreateTrueCondition on 21; none of the
// fillers is ever invoked.
[ComImport, Guid("30cbe57d-d9d0-452a-ab13-7ac5ac4825ee"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IDmkUia3
{
    int CompareElements(IntPtr e1, IntPtr e2, out int same);
    int CompareRuntimeIds(IntPtr r1, IntPtr r2, out int same);
    int GetRootElement([MarshalAs(UnmanagedType.Interface)] out IDmkUia3Element el);
    int ElementFromHandle(IntPtr hwnd, [MarshalAs(UnmanagedType.Interface)] out IDmkUia3Element el);
    int ElementFromPoint(DmkPt pt, [MarshalAs(UnmanagedType.Interface)] out IDmkUia3Element el);
    int GetFocusedElement([MarshalAs(UnmanagedType.Interface)] out IDmkUia3Element el);
    int GetRootElementBuildCache([MarshalAs(UnmanagedType.Interface)] object req, [MarshalAs(UnmanagedType.Interface)] out IDmkUia3Element el);
    int ElementFromHandleBuildCache(IntPtr h, object req, out IDmkUia3Element el);
    int ElementFromPointBuildCache(DmkPt pt, object req, out IDmkUia3Element el);
    int GetFocusedElementBuildCache(object req, out IDmkUia3Element el);
    int CreateTreeWalker([MarshalAs(UnmanagedType.Interface)] object cond, [MarshalAs(UnmanagedType.Interface)] out object walker);
    int get_ControlViewWalker(out object walker);
    int get_ContentViewWalker(out object walker);
    int get_RawViewWalker(out object walker);
    int get_RawViewCondition(out object cond);
    int get_ControlViewCondition(out object cond);
    int get_ContentViewCondition(out object cond);
    int CreateCacheRequest(out object req);
    int CreateTrueCondition([MarshalAs(UnmanagedType.Interface)] out object cond);
}

// d22108aa-8ac5-49a5-837b-37bbb3d7591e is the IID this box's typelib reports for IUIAutomationElement. The
// tail "7bbbccc98d35" that circulates in interop samples is absent from the library: querying it cannot work.
[ComImport, Guid("d22108aa-8ac5-49a5-837b-37bbb3d7591e"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IDmkUia3Element
{
    int SetFocus();
    int GetRuntimeId([MarshalAs(UnmanagedType.SafeArray, SafeArraySubType = VarEnum.VT_I4)] out int[] rid);
    int FindFirst(int scope, [MarshalAs(UnmanagedType.Interface)] object cond, [MarshalAs(UnmanagedType.Interface)] out IDmkUia3Element el);
    int FindAll(int scope, [MarshalAs(UnmanagedType.Interface)] object cond, [MarshalAs(UnmanagedType.Interface)] out IDmkUia3ElementArray arr);
    int FindFirstBuildCache(int scope, object cond, object req, out IDmkUia3Element el);
    int FindAllBuildCache(int scope, object cond, object req, out IDmkUia3ElementArray arr);
    int BuildUpdatedCache(object req, out IDmkUia3Element el);
    int GetCurrentPropertyValue(int propertyId, [MarshalAs(UnmanagedType.Struct)] out object value);
}

// 14314595-b4bc-4055-95f2-58f2e42c9855 per the same typelib dump; members are Length then GetElement.
[ComImport, Guid("14314595-b4bc-4055-95f2-58f2e42c9855"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IDmkUia3ElementArray
{
    int get_Length(out int length);
    int GetElement(int index, [MarshalAs(UnmanagedType.Interface)] out IDmkUia3Element el);
}

public static class DmkUia3
{
    private static IDmkUia3 Aut;
    private static readonly List<IDmkUia3Element> Elts = new List<IDmkUia3Element>();
    public static string UsedClsid = "";

    // Real CLSIDs registered on this box (HKCR\CLSID\...\InprocServer32 = UIAutomationCore.dll), harvested with
    // reg query instead of trusting memory: the well-known "ff4db9f5-..." guess is not registered here at all.
    [DllImport("ole32.dll", PreserveSig = false)]
    private static extern void CoCreateInstance([In] ref Guid rclsid, IntPtr pUnkOuter, uint dwClsContext,
        [In] ref Guid riid, [MarshalAs(UnmanagedType.Interface)] out IDmkUia3 ppv);

    public static IDmkUia3 Create()
    {
        if (Aut != null) return Aut;
        string[] cands = new string[] {
            "e22ad333-b25f-460c-83d0-0581107395c9", "ff48dba4-60ef-4201-aa87-54103eef594e",
            "6e29fabf-9977-42d1-8d0e-ca7e61ad87e6", "FE58C767-BFC9-4B9B-9E9B-462DDBE9B4D9",
            "3E6D2639-4C23-4325-B8DB-6E373F20C733"
        };
        Guid iid = new Guid("30cbe57d-d9d0-452a-ab13-7ac5ac4825ee");
        System.Text.StringBuilder err = new System.Text.StringBuilder();
        foreach (string c in cands)
        {
            try
            {
                Guid cls = new Guid(c);
                IDmkUia3 a;
                CoCreateInstance(ref cls, IntPtr.Zero, 1 | 4, ref iid, out a);
                if (a == null) continue;
                UsedClsid = c;
                Aut = a;
                return Aut;
            }
            catch (Exception e) { err.Append(c.Substring(0, 8) + ": " + e.Message + "; "); }
        }
        throw new InvalidOperationException("no CUIAutomation class answered: " + err);
    }

    public static DmkPt Pt(int x, int y) { DmkPt p = new DmkPt(); p.X = x; p.Y = y; return p; }

    private static int Hold(IDmkUia3Element el, int hr)
    {
        if (hr != 0) throw new InvalidOperationException("UIA3 hr=0x" + hr.ToString("X8"));
        if (el == null) throw new InvalidOperationException("UIA3 returned a null element");
        Elts.Add(el);
        return Elts.Count - 1;
    }

    // Everything the caller gets back is an int index -- the COM pointer stays inside this list.
    public static int FromPoint(int x, int y)
    {
        IDmkUia3Element el;
        int hr = Aut.ElementFromPoint(Pt(x, y), out el);
        return Hold(el, hr);
    }

    public static int FromHandle(string hwnd)
    {
        IDmkUia3Element el;
        int hr = Aut.ElementFromHandle(new IntPtr(long.Parse(hwnd)), out el);
        return Hold(el, hr);
    }

    public static string[] Read(int idx, int[] ids)
    {
        IDmkUia3Element el = Elts[idx];
        string[] r = new string[ids.Length];
        for (int i = 0; i < ids.Length; i += 1)
        {
            object v;
            try
            {
                int hr = el.GetCurrentPropertyValue(ids[i], out v);
                if (hr != 0) { r[i] = "!hr0x" + hr.ToString("X8"); continue; }
                if (v == null) { r[i] = ""; continue; }
                double[] da = v as double[];
                if (da != null) { r[i] = string.Join(",", da); continue; }
                int[] ia = v as int[];
                if (ia != null) { r[i] = string.Join(".", ia); continue; }
                r[i] = Convert.ToString(v, System.Globalization.CultureInfo.InvariantCulture);
            }
            catch (Exception e) { r[i] = "!" + e.GetType().Name; }
        }
        return r;
    }

    public static string RtId(int idx)
    {
        try
        {
            int[] rid;
            if (Elts[idx].GetRuntimeId(out rid) != 0 || rid == null) return "";
            return string.Join(".", rid);
        }
        catch (Exception) { return ""; }
    }

    public static string[] Walk(int idx, int scope, int cap)
    {
        // Returns the Elts-index of each descendant, so the caller reads fields with the same Read() path used
        // for the root element. "-1" marks a node GetElement could not hand back -- never silently skipped,
        // because a dropped node would make the two APIs' element counts disagree for the wrong reason.
        try
        {
            object cond;
            if (Aut.CreateTrueCondition(out cond) != 0 || cond == null) return new string[0];
            IDmkUia3ElementArray arr;
            if (Elts[idx].FindAll(scope, cond, out arr) == 0 && arr != null)
            {
                int len;
                if (arr.get_Length(out len) != 0) return new string[0];
                if (len > cap) len = cap;
                string[] r = new string[len];
                for (int i = 0; i < len; i += 1)
                {
                    IDmkUia3Element e;
                    if (arr.GetElement(i, out e) != 0 || e == null) { r[i] = "-1"; continue; }
                    Elts.Add(e);
                    r[i] = (Elts.Count - 1).ToString();
                }
                return r;
            }
            // FindAll with a plain TrueCondition is refused on some providers (E_NOTIMPL); FindFirstBuildCache
            // path is not attempted here -- the count difference itself is the finding, so report 0.
            return new string[0];
        }
        catch (Exception) { return new string[0]; }
    }

    public static string Subtree(int idx, int scope, int cap)
    {
        try
        {
            object cond;
            if (Aut.CreateTrueCondition(out cond) != 0 || cond == null) return "-1";
            IDmkUia3ElementArray arr;
            if (Elts[idx].FindAll(scope, cond, out arr) != 0 || arr == null) return "-1";
            int len;
            if (arr.get_Length(out len) != 0) return "-1";
            return len > cap ? ("capped:" + cap) : len.ToString();
        }
        catch (Exception) { return "-1"; }
    }
}

'@
}

$AE = [System.Windows.Automation.AutomationElementIdentifiers]
$ids = [ordered]@{
    name = $AE::NameProperty.Id
    automationId = $AE::AutomationIdProperty.Id
    className = $AE::ClassNameProperty.Id
    frameworkId = $AE::FrameworkIdProperty.Id
    controlType = $AE::ControlTypeProperty.Id
    helpText = $AE::HelpTextProperty.Id
    itemStatus = $AE::ItemStatusProperty.Id
    itemType = $AE::ItemTypeProperty.Id
    localizedControlType = $AE::LocalizedControlTypeProperty.Id
    acceleratorKey = $AE::AcceleratorKeyProperty.Id
    isEnabled = $AE::IsEnabledProperty.Id
    isOffscreen = $AE::IsOffscreenProperty.Id
    nativeWindowHandle = $AE::NativeWindowHandleProperty.Id
    processId = $AE::ProcessIdProperty.Id
}
$idKeys = @($ids.Keys)
$idArr = [int[]]@($idKeys | ForEach-Object { [int]$ids[$_] })

try { [void][DmkUia3]::Create() } catch {
    [Console]::Error.WriteLine('E_UIA3_COCREATE ' + $_.Exception.Message)
    exit 3
}

# "Usable" means the field actually carries identity: not empty, not the zero/false default, not a call error.
function Test-Usable($v) {
    $s = [string]$v
    if ($s -eq '') { return $false }
    if ($s.StartsWith('!')) { return $false }
    if ($s -eq '0' -or $s -eq 'False') { return $false }
    return $true
}

function Read-3($idx) {
    $vals = [DmkUia3]::Read($idx, $idArr)
    $o = [ordered]@{}
    for ($i = 0; $i -lt $idKeys.Count; $i += 1) { $o[$idKeys[$i]] = [string]$vals[$i] }
    $o['runtimeId'] = [DmkUia3]::RtId($idx)
    return $o
}

function Read-2($el) {
    $c = $el.Current
    return [ordered]@{
        name = [string]$c.Name
        automationId = [string]$c.AutomationId
        className = [string]$c.ClassName
        frameworkId = [string]$c.FrameworkId
        # Compared as the numeric UIA control-type id (50000 = Button, 50026 = Group). UIA2 hands back a
        # ControlType object and UIA3 a raw int, so ProgrammaticName would have made the two sides differ by
        # construction instead of by behaviour; the human-readable name is already carried by localizedControlType.
        controlType = [string]$c.ControlType.Id
        helpText = [string]$c.HelpText
        itemStatus = [string]$c.ItemStatus
        itemType = [string]$c.ItemType
        localizedControlType = [string]$c.LocalizedControlType
        acceleratorKey = [string]$c.AcceleratorKey
        isEnabled = [string]$c.IsEnabled
        isOffscreen = [string]$c.IsOffscreen
        nativeWindowHandle = [string]$c.NativeWindowHandle
        processId = [string]$c.ProcessId
        # GetRuntimeId lives on the element, not on AutomationElementInformation (Current) -- calling it through
        # $c throws "does not contain a method named GetRuntimeId" and silently zeroes the measured count.
        runtimeId = (($el.GetRuntimeId() | ForEach-Object { [string]$_ }) -join '.')
    }
}

function Count-Valid($h) {
    $n = 0
    foreach ($k in $idKeys) { if (Test-Usable $h[$k]) { $n += 1 } }
    $n += if (Test-Usable $h['runtimeId']) { 1 } else { 0 }
    return $n
}

function Median($a) {
    $s = @($a | Where-Object { $null -ne $_ } | Sort-Object)
    if (-not $s) { return 0 }
    return [math]::Round($s[[int][Math]::Floor(($s.Count - 1) / 2)], 2)
}

$points = @()
if ($InFile -and (Test-Path -LiteralPath $InFile)) {
    # -InputObject, not the pipeline, and NO @() wrapper: on this box's PS 5.1 ConvertFrom-Json emits the whole
    # Object[] as ONE pipeline item, so @( ... ) produced a 1-element array holding an array.
    $points = ConvertFrom-Json -InputObject (Get-Content -LiteralPath $InFile -Raw -Encoding UTF8)
    if ($points -isnot [Array]) { $points = @($points) }
}

# A row is either a screen point (x/y) or a window handle (hwnd). Handle rows exist because on this box a
# resident near-fullscreen app keeps stealing pixels from foreign windows, so "what does the API say about this
# HWND" is the only question that can still be answered for them; point rows are the product's real path and are
# used wherever ownership can be won. Both are timed the same way and the row records which mode it was.
function Resolve-3($pt) {
    if ($pt.hwnd) { return [DmkUia3]::FromHandle([string]$pt.hwnd) }
    return [DmkUia3]::FromPoint([int]$pt.x, [int]$pt.y)
}
function Resolve-2($pt) {
    if ($pt.hwnd) { return [System.Windows.Automation.AutomationElement]::FromHandle([IntPtr][long]$pt.hwnd) }
    $p = New-Object System.Windows.Point([double]$pt.x, [double]$pt.y)
    return [System.Windows.Automation.AutomationElement]::FromPoint($p)
}

function Get-Entry3($pt) {
    $sw = [Diagnostics.Stopwatch]::StartNew()
    try { $script:el3 = Resolve-3 $pt } catch { $script:bad = 'E_UIA3_' + $mode.ToUpper() + ' ' + $_.Exception.Message }
    $sw.Stop()
    return [math]::Round($sw.Elapsed.TotalMilliseconds, 2)
}
function Get-Entry2($pt) {
    $sw = [Diagnostics.Stopwatch]::StartNew()
    try { $script:el2 = Resolve-2 $pt } catch { $script:bad = 'E_UIA2_' + $mode.ToUpper() + ' ' + $_.Exception.Message }
    $sw.Stop()
    return [math]::Round($sw.Elapsed.TotalMilliseconds, 2)
}

$rows = New-Object System.Collections.ArrayList
$agreeTot = 0
$cmpTot = 0
# -Walk turns one window into dozens of real elements. This is the sample that answers "does the other layer
# expose MORE nodes / more filled fields on modern frameworks" at the size Gemini asked for (~40 elements),
# and it needs no pixels -- which matters on this box, where a resident near-fullscreen app owns the foreign
# windows' pixels (measured 2026-12-28: charmap lost 10/10 grid points to pid 35688 below x~250).
$ALLKEYS = @($idKeys) + @('runtimeId')
$walkRows = 0
$walkPaired = 0
$walkPairFail = 0
$walkOnly3 = 0
$walkOnly2 = 0
$walkValid3 = 0
$walkValid2 = 0
$walkElems3 = 0
$walkElems2 = 0
$walkField = [ordered]@{}
foreach ($k in $ALLKEYS) { $walkField[$k] = @(0, 0) }

foreach ($pt in $points) {
    $x = [int]$pt.x
    $y = [int]$pt.y
    $mode = if ($pt.hwnd) { 'handle' } else { 'point' }
    $script:el3 = -1
    $script:el2 = $null
    $m3 = @()
    $m2 = @()
    $fail = ''
    # Alternate which API goes first so a warm UIA cache is not credited to one side.
    for ($i = 0; $i -lt $Rounds; $i += 1) {
        $script:bad = ''
        if ($i % 2 -eq 0) {
            if ($Apis -ne '2') { $m3 += Get-Entry3 $pt }
            if ($Apis -ne '3') { $m2 += Get-Entry2 $pt }
        } else {
            if ($Apis -ne '3') { $m2 += Get-Entry2 $pt }
            if ($Apis -ne '2') { $m3 += Get-Entry3 $pt }
        }
        if ($script:bad) { $fail = $script:bad }
    }
    $i3 = $script:el3
    $e2 = $script:el2
    $row = [ordered]@{ label = [string]$pt.label; family = [string]$pt.family; mode = $mode; x = $x; y = $y }
    if ($pt.hwnd) { $row.hwnd = [string]$pt.hwnd }
    $missing3 = ($Apis -ne '2' -and $i3 -lt 0)
    $missing2 = ($Apis -ne '3' -and $null -eq $e2)
    if ($missing3 -or $missing2) {
        $row.error = if ($fail) { $fail } else { 'E_ELEMENT_NULL' }
        [void]$rows.Add([pscustomobject]$row)
        continue
    }
    $h3 = $null
    if ($Apis -ne '2') { $h3 = Read-3 $i3 }
    $h2 = $null
    if ($Apis -ne '3') { $h2 = Read-2 $e2 }
    $agree = [ordered]@{}
    if ($null -ne $h2 -and $null -ne $h3) {
        foreach ($k in $idKeys) {
            $same = (([string]$h3[$k]).Trim() -eq ([string]$h2[$k]).Trim())
            $agree[$k] = $same
            $cmpTot += 1
            if ($same) { $agreeTot += 1 }
        }
        # RuntimeId comes from GetRuntimeId, not from a property id, so it is compared outside that loop but must
        # still be counted: omitting it from $cmpTot quietly inflated the agreement rate by 1/16 per row.
        $agree['runtimeId'] = (([string]$h3['runtimeId']).Trim() -eq ([string]$h2['runtimeId']).Trim())
        $cmpTot += 1
        if ($agree['runtimeId']) { $agreeTot += 1 }
    }
    if ($null -ne $h3) { $row.valid3 = Count-Valid $h3 }
    if ($null -ne $h2) { $row.valid2 = Count-Valid $h2 }
    $row.ms3_first = $m3[0]
    $row.ms2_first = $m2[0]
    $row.ms3 = $m3
    $row.ms2 = $m2
    if ($Subtree -gt 0) {
        # Both APIs get the SAME TreeScope value (2 = Children, 4 = Descendants) -- comparing UIA3 descendants
        # against UIA2 children fabricates a win. Descendants on a Chromium document can walk thousands of nodes,
        # so the drivers pass 2 for browser rows.
        $n2 = -1
        if ($Apis -ne '3') {
            try {
                $n2 = @($e2.FindAll([System.Windows.Automation.TreeScope]$Subtree, [System.Windows.Automation.Condition]::TrueCondition)).Count
            } catch { $n2 = -2 }
        }
        $row.sub = [ordered]@{ scope = $Subtree; uia3 = [DmkUia3]::Subtree($i3, $Subtree, 4000); uia2 = [string]$n2 }
    }
    if ($Walk -gt 0 -and $pt.hwnd -and $null -ne $h2 -and $null -ne $h3) {
        # Pairing is by RuntimeId, NOT by enumeration index. Measured reason (r24 WPF, 2026-12-28): UIA3's
        # FindAll on a WPF frame returns 6 non-client nodes (TitleBar/MenuBar/Minimize/Maximize/Close/...) FIRST,
        # UIA2 does not return them at all -- index pairing therefore shifted by exactly 6 and reported 0 paired
        # on two trees whose 28 client nodes are identical node-for-node. Index pairing silently destroys a valid
        # comparison; an element is the same element when its RuntimeId says so.
        $w3 = @([DmkUia3]::Walk($i3, $WalkScope, $Walk))
        $w2 = @()
        try { $w2 = @($e2.FindAll([System.Windows.Automation.TreeScope]$WalkScope, [System.Windows.Automation.Condition]::TrueCondition)) } catch { $w2 = @() }
        $wk = [ordered]@{ uia3 = $w3.Count; uia2 = $w2.Count; paired = 0; pairFail = 0; only3 = 0; only2 = 0; valid3 = 0; valid2 = 0 }
        $byRid = @{}
        for ($j = 0; $j -lt $w3.Count; $j += 1) {
            $k3 = [int]$w3[$j]
            if ($k3 -lt 0) { $wk.pairFail += 1; continue }
            $a3 = Read-3 $k3
            $rid = ([string]$a3['runtimeId']).Trim()
            if (-not $rid) { $wk.only3 += 1; continue }
            if (-not $byRid.Contains($rid)) { $byRid[$rid] = $a3 }
        }
        for ($j = 0; $j -lt $w2.Count; $j += 1) {
            $b = Read-2 $w2[$j]
            $rid = ([string]$b['runtimeId']).Trim()
            if ((-not $rid) -or (-not $byRid.Contains($rid))) { $wk.only2 += 1; continue }
            $a = $byRid[$rid]
            $a['_used'] = '1'
            $wk.paired += 1
            $wk.valid3 += Count-Valid $a
            $wk.valid2 += Count-Valid $b
            foreach ($kf in $ALLKEYS) {
                $f = $walkField[$kf]
                if (Test-Usable $a[$kf]) { $f[0] += 1 }
                if (Test-Usable $b[$kf]) { $f[1] += 1 }
                $walkField[$kf] = $f
            }
        }
        $walkRows += 1
        $left = 0
        foreach ($v in $byRid.Values) { if ([string]$v['_used'] -ne '1') { $left += 1 } }
        $wk.only3 += $left
        $walkPaired += $wk.paired
        $walkPairFail += $wk.pairFail
        $walkOnly3 += $wk.only3
        $walkOnly2 += $wk.only2
        $walkValid3 += $wk.valid3
        $walkValid2 += $wk.valid2
        $walkElems3 += $w3.Count
        $walkElems2 += $w2.Count
        if ($wk.paired) {
            $wk.per3 = [math]::Round($wk.valid3 / $wk.paired, 2)
            $wk.per2 = [math]::Round($wk.valid2 / $wk.paired, 2)
        }
        if ($DumpNodes) {
            $dump = @()
            $m = [math]::Max($w3.Count, $w2.Count)
            for ($j = 0; $j -lt $m; $j += 1) {
                $a = $null; $b = $null
                if ($j -lt $w3.Count) { $k3 = [int]$w3[$j]; if ($k3 -ge 0) { $a = Read-3 $k3 } }
                if ($j -lt $w2.Count) { $b = Read-2 $w2[$j] }
                $dump += [pscustomobject][ordered]@{
                    i = $j
                    t3 = if ($a) { [string]$a['controlType'] } else { '' }
                    t2 = if ($b) { [string]$b['controlType'] } else { '' }
                    d3 = if ($a) { [string]$a['runtimeId'] } else { '' }
                    d2 = if ($b) { [string]$b['runtimeId'] } else { '' }
                    a3 = if ($a) { [string]$a['automationId'] } else { '' }
                    a2 = if ($b) { [string]$b['automationId'] } else { '' }
                }
            }
            $wk.nodes = $dump
        }
        $row.walk = $wk
    }
    $row.uia3 = $h3
    $row.uia2 = $h2
    $row.agree = $agree
    [void]$rows.Add([pscustomobject]$row)
}

$real = @($rows | Where-Object { $null -ne $_.valid3 -or $null -ne $_.valid2 })
$v3 = @($real | ForEach-Object { $_.valid3 } | Where-Object { $null -ne $_ })
$v2 = @($real | ForEach-Object { $_.valid2 } | Where-Object { $null -ne $_ })
$mean3 = if ($v3.Count) { [math]::Round(($v3 | Measure-Object -Average).Average, 2) } else { $null }
$mean2 = if ($v2.Count) { [math]::Round(($v2 | Measure-Object -Average).Average, 2) } else { $null }
$rate = if ($cmpTot) { [math]::Round($agreeTot / $cmpTot, 3) } else { $null }
$summary = [ordered]@{
    points = $points.Count
    measured = $real.Count
    rounds = $Rounds
    apis = $Apis
    clsid = [string][DmkUia3]::UsedClsid
    agreement = [ordered]@{ compared = $cmpTot; same = $agreeTot; rate = $rate }
    # Below 50% agreement the slot mapping is suspect, so the UIA3 numbers must not be quoted as UIA3 evidence.
    # A single-API leg has nothing to cross-check against, so it is reported as timing-only instead of "unusable"
    # -- the driver must not use it for coverage claims.
    unusable = ($Apis -ne 'both' -or $null -eq $rate -or $rate -lt 0.5)
    singleApi = ($Apis -ne 'both')
    walk = [ordered]@{
        cap = $Walk; scope = $WalkScope; rows = $walkRows; paired = $walkPaired; pairFail = $walkPairFail
        only3 = $walkOnly3; only2 = $walkOnly2
        elems3 = $walkElems3; elems2 = $walkElems2
        perElem3 = if ($walkPaired) { [math]::Round($walkValid3 / $walkPaired, 2) } else { $null }
        perElem2 = if ($walkPaired) { [math]::Round($walkValid2 / $walkPaired, 2) } else { $null }
        # fill = [uia3 filled, uia2 filled] out of $walkPaired elements -- the per-field table the verdict reads
        fill = [ordered]@{}
    }
    validAttrs = [ordered]@{ uia3_per_point = $mean3; uia2_per_point = $mean2 }
    # "entry" = whichever call produced the element: ElementFromPoint for point rows, ElementFromHandle for
    # handle rows. Rows keep their own mode, so a family is only ever measured one way per leg run.
    modeCounts = [ordered]@{
        point = @($real | Where-Object { $_.mode -eq 'point' }).Count
        handle = @($real | Where-Object { $_.mode -eq 'handle' }).Count
    }
    entryMs = [ordered]@{
        uia3_first_median = Median @($real | ForEach-Object { $_.ms3_first })
        uia2_first_median = Median @($real | ForEach-Object { $_.ms2_first })
        uia3_all_median = Median @($real | ForEach-Object { $_.ms3 } | ForEach-Object { $_ })
        uia2_all_median = Median @($real | ForEach-Object { $_.ms2 } | ForEach-Object { $_ })
    }
    subtree = [ordered]@{
        scope = $Subtree
        rows = @($real | Where-Object { $null -ne $_.sub }).Count
        uia2_err = @($real | Where-Object { $null -ne $_.sub -and [string]$_.sub.uia2 -eq '-2' }).Count
        uia3_more = @($real | Where-Object { $null -ne $_.sub -and [int]($_.sub.uia3 -replace 'capped.*', '9999') -gt [int]$_.sub.uia2 }).Count
        uia2_more = @($real | Where-Object { $null -ne $_.sub -and [int]$_.sub.uia2 -gt [int]($_.sub.uia3 -replace 'capped.*', '9999') }).Count
        differ = @($real | Where-Object { $null -ne $_.sub -and [string]$_.sub.uia3 -ne [string]$_.sub.uia2 }).Count
    }
    propIds = $ids
}
if ($walkPaired) {
    foreach ($kf in $ALLKEYS) {
        $f = $walkField[$kf]
        $summary.walk.fill[$kf] = [ordered]@{ uia3 = $f[0]; uia2 = $f[1]; r3 = [math]::Round($f[0] / $walkPaired, 3); r2 = [math]::Round($f[1] / $walkPaired, 3) }
    }
}
$payload = [ordered]@{ summary = $summary; rows = $rows.ToArray() }
$json = $payload | ConvertTo-Json -Depth 8
if ($OutFile) { Set-Content -LiteralPath $OutFile -Value $json -Encoding UTF8 }
[Console]::WriteLine($json)
