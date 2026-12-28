# uia-lazy.ps1 -- R2-2 measurement leg: does a Chromium/Electron UIA tree stay an empty shell until
# WM_GETOBJECT arrives, and how long does materialisation actually take?
# One process = one trial, on purpose: the browser caches its provider once activated, so any warm
# in-process repeat would fake a "fast activation" reading. The caller relaunches the target between trials.
# We deliberately drive UIA2 (System.Windows.Automation) here because that is what the shipping probe
# (picker/uia-probe.ps1) uses -- the question is what OUR code sees on a cold browser, not what a
# different client API would see.
# Encoding rule (DM-011): UTF-8 BOM + CRLF + pure ASCII.
[CmdletBinding()]
param(
    [long]$Hwnd = 0,
    [int]$PollMs = 50,
    [int]$DeadlineMs = 1500,
    [int]$WarmWaitMs = 0,
    [switch]$SkipGetObj,
    [long]$WaitPid = 0,
    [int]$WaitMs = 45000,
    [switch]$AnyWin,
    [string]$ChildClass = '',
    [int]$ChildWaitMs = 5000,
    [string]$Label = ''
)

[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$ErrorActionPreference = 'Stop'

Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
Add-Type -AssemblyName WindowsBase

Add-Type -ReferencedAssemblies @('UIAutomationClient', 'UIAutomationTypes', 'WindowsBase', 'System') -TypeDefinition @'
using System;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Windows.Automation;

public static class DmkLazy
{
    public const int WM_GETOBJECT = 0x003D;
    public const int OBJID_CLIENT = unchecked((int)0xFFFFFFFC);
    public const int SMTO_NORMAL = 0x0000;

    [DllImport("user32.dll", CharSet = CharSet.Auto)]
    public static extern IntPtr SendMessageTimeout(IntPtr hWnd, int msg, IntPtr wParam, IntPtr lParam,
        int flags, uint timeoutMs, out IntPtr result);

    // Bounded walk: a real browser tree can be thousands of nodes, and an unbounded recursive FindAll
    // per poll would measure our own traversal cost instead of the provider's activation cost.
    // Returns [count, buttons, docs, editables, maxDepth]: a browser chrome shell also has >3 nodes, so
    // "did the tree appear" alone cannot tell whether the PAGE content is reachable -- that is the
    // question DeskMark actually cares about (can we point at a web control right after cold start).
    public static string[] Count3(AutomationElement el, int cap, long deadlineTicks)
    {
        int n = 0, btn = 0, doc = 0, edt = 0, depth = 0;
        AutomationElement[] stack = new AutomationElement[cap + 8];
        int[] dstack = new int[cap + 8];
        int sp = 0;
        stack[sp] = el; dstack[sp] = 1; sp += 1;
        while (sp > 0 && n < cap)
        {
            sp -= 1;
            AutomationElement cur = stack[sp];
            int d = dstack[sp];
            if (d > depth) depth = d;
            if (Stopwatch.GetTimestamp() > deadlineTicks) return new string[] { "-1", "0", "0", "0", "0" };
            n += 1;
            try
            {
                string ct = cur.Current.ControlType.ProgrammaticName;
                if (ct.IndexOf("Button") >= 0) btn += 1;
                else if (ct.IndexOf("Document") >= 0) doc += 1;
                else if (ct.IndexOf("Edit") >= 0) edt += 1;
            }
            catch (Exception) { }
            try
            {
                AutomationElement child = TreeWalker.ControlViewWalker.GetFirstChild(cur);
                while (child != null && sp < cap)
                {
                    stack[sp] = child; dstack[sp] = d + 1; sp += 1;
                    child = TreeWalker.ControlViewWalker.GetNextSibling(child);
                }
            }
            catch (Exception) { }
        }
        return new string[] { n.ToString(), btn.ToString(), doc.ToString(), edt.ToString(), depth.ToString() };
    }

    public static AutomationElement Root(IntPtr h)
    {
        return AutomationElement.FromHandle(h);
    }

    public static string Meta(AutomationElement el)
    {
        if (el == null) return "";
        try
        {
            return el.Current.ControlType.ProgrammaticName + "|" + el.Current.ClassName + "|" +
                   el.Current.IsControlElement + "|" + (el.Current.Name == null ? 0 : el.Current.Name.Length);
        }
        catch (Exception e) { return "E_META " + e.GetType().Name; }
    }

    public static string ProcOf(IntPtr h)
    {
        try
        {
            uint pid;
            GetWindowThreadProcessId(h, out pid);
            if (pid == 0) return "";
            return Process.GetProcessById((int)pid).ProcessName;
        }
        catch (Exception) { return ""; }
    }

    [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);

    public delegate bool EnumProc(IntPtr h, IntPtr l);
    [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc cb, IntPtr l);

    public delegate bool EnumChildProc(IntPtr h, IntPtr l);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    public static extern int GetClassName(IntPtr h, System.Text.StringBuilder s, int max);
    [DllImport("user32.dll")] public static extern bool EnumChildWindows(IntPtr parent, EnumChildProc cb, IntPtr l);

    // Gemini's protocol says "send WM_GETOBJECT to the content-area HWND" -- for Chromium that is the render-widget child
    // HWND, not the frame. This finds it by class-name fragment so the two targets can be measured separately.
    public static IntPtr FindChild(IntPtr parent, string classPart)
    {
        IntPtr found = IntPtr.Zero;
        EnumChildProc cb = delegate (IntPtr h, IntPtr l)
        {
            if (found != IntPtr.Zero) return true;
            System.Text.StringBuilder sb = new System.Text.StringBuilder(256);
            GetClassName(h, sb, 256);
            if (sb.ToString().IndexOf(classPart, StringComparison.OrdinalIgnoreCase) >= 0) found = h;
            return true;
        };
        EnumChildWindows(parent, cb, IntPtr.Zero);
        return found;
    }

    public static string ClassOf(IntPtr h)
    {
        System.Text.StringBuilder sb = new System.Text.StringBuilder(256);
        GetClassName(h, sb, 256);
        return sb.ToString();
    }
    [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
    [DllImport("user32.dll")] public static extern int GetWindowTextLength(IntPtr h);

    public struct RECT { public int Left; public int Top; public int Right; public int Bottom; }
    [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    public static extern int GetWindowTextW(IntPtr h, System.Text.StringBuilder s, int max);
    public static string TitleOf(IntPtr h)
    {
        System.Text.StringBuilder sb = new System.Text.StringBuilder(512);
        GetWindowTextW(h, sb, 512);
        return sb.ToString();
    }

    // In-process window watcher: spawning a fresh PowerShell per poll costs ~700ms, which is longer than
    // the whole activation window we are trying to observe. This runs inside the already-warmed client
    // process so the first UIA contact happens tens of milliseconds after the window appears.
    // requireTitle=false is the honest cold gate: Chromium gives the browser window a real page title only
    // after the document commits, so a title-gated watcher silently measures a warm page.
    public static IntPtr FindTop(long pid, bool requireTitle)
    {
        IntPtr found = IntPtr.Zero;
        EnumProc cb = delegate (IntPtr h, IntPtr l)
        {
            uint p;
            GetWindowThreadProcessId(h, out p);
            if (found != IntPtr.Zero || (long)p != pid || !IsWindowVisible(h)) return true;
            if (requireTitle && GetWindowTextLength(h) <= 0) return true;
            RECT r;
            if (!GetWindowRect(h, out r)) return true;
            if (r.Right - r.Left < 100 || r.Bottom - r.Top < 100) return true;
            found = h;
            return true;
        };
        EnumWindows(cb, IntPtr.Zero);
        return found;
    }

    // The very first child probe, timed on its own: a null here with a later non-null means async
    // materialisation; a non-null means the provider built the subtree inside this call (lazy on demand).
    public static AutomationElement FirstChild(AutomationElement el)
    {
        try { return TreeWalker.ControlViewWalker.GetFirstChild(el); }
        catch (Exception) { return null; }
    }
}
'@

$h = [IntPtr]$Hwnd
$waitMode = ($WaitPid -gt 0)
$appearMs = $null
if ($waitMode)
{
    $t0 = [Environment]::TickCount
    while ($true)
    {
        $cand = [DmkLazy]::FindTop($WaitPid, (-not $AnyWin))
        if ($cand -ne [IntPtr]::Zero) { $h = $cand; break }
        $slept = [Math]::Abs([Environment]::TickCount - $t0)
        if ($slept -ge $WaitMs) { break }
        Start-Sleep -Milliseconds 20
    }
    if ($h -eq [IntPtr]::Zero)
    {
        [Console]::WriteLine($(ConvertTo-Json -InputObject ([ordered]@{ label = $Label; error = 'E_WAIT_WINDOW pid=' + $WaitPid + ' waited_ms=' + [Math]::Abs([Environment]::TickCount - $t0) }) -Compress -Depth 4))
        return
    }
}

$parentH = [long]$h
$childFound = $false
if ($ChildClass -and $h -ne [IntPtr]::Zero)
{
    $tc = [Environment]::TickCount
    while ($true)
    {
        $c = [DmkLazy]::FindChild($h, $ChildClass)
        if ($c -ne [IntPtr]::Zero) { $h = $c; $childFound = $true; break }
        if ([Math]::Abs([Environment]::TickCount - $tc) -ge $ChildWaitMs) { break }
        Start-Sleep -Milliseconds 20
    }
}

$sw = [System.Diagnostics.Stopwatch]::StartNew()
$out = [ordered]@{
    label = $Label
    hwnd = [long]$h
    parent_hwnd = $parentH
    child_class = $ChildClass
    child_found = $childFound
    hwnd_class = [DmkLazy]::ClassOf($h)
    wait_mode = $waitMode
    wait_gate = $(if ($waitMode) { if ($AnyWin) { 'any' } else { 'title' } } else { 'handle' })
    title_at_contact = ''
    # When we contact the render-widget CHILD hwnd, TitleOf($h) is the child's own caption ("Chrome Legacy
    # Window"), which says nothing about whether the page had committed yet. The frame's caption is the
    # only honest "was this earlier than the title gate?" signal, so record both.
    parent_title_at_contact = ''
    title_after = ''
    proc = [DmkLazy]::ProcOf($h)
    getobject = $null
    root_call_ms = $null
    first_call_ms = $null
    first_child_at_call = $null
    t0_ms = $null
    t0_nodes = $null
    t0_buttons = $null
    t0_docs = $null
    t0_edit = $null
    t0_depth = $null
    t0_meta = ''
    first_child_ms = $null
    first_3_ms = $null
    deadline_nodes = $null
    final_nodes = $null
    final_buttons = $null
    final_docs = $null
    reached = $false
    timeline = @()
    error = ''
}

try {
    $out.title_at_contact = [DmkLazy]::TitleOf($h)
    $out.parent_title_at_contact = [DmkLazy]::TitleOf([IntPtr]$parentH)
    if (-not $SkipGetObj) {
        $lr = [IntPtr]::Zero
        # LRESULT != 0 means some UIA/provider answered the handshake; 0 means nobody claimed the window yet.
        $ok = [DmkLazy]::SendMessageTimeout($h, [DmkLazy]::WM_GETOBJECT, [IntPtr]::Zero,
            [IntPtr][DmkLazy]::OBJID_CLIENT, [DmkLazy]::SMTO_NORMAL, 1000, [ref] $lr)
        $out.getobject = [ordered]@{ ms = $sw.ElapsedMilliseconds; sent = [bool]$ok; lresult = [long]$lr; answered = ([long]$lr -ne 0) }
    }
    if ($WarmWaitMs -gt 0) { Start-Sleep -Milliseconds $WarmWaitMs }

    $rtT = $sw.ElapsedMilliseconds
    $root = [DmkLazy]::Root($h)
    $out.root_call_ms = $sw.ElapsedMilliseconds - $rtT
    $cap = 400
    $hardDeadline = [System.Diagnostics.Stopwatch]::GetTimestamp() + [int]([TimeSpan]::FromMilliseconds(2500).Ticks)
    $fcT = $sw.ElapsedMilliseconds
    $fc = [DmkLazy]::FirstChild($root)
    $out.first_call_ms = $sw.ElapsedMilliseconds - $fcT
    $out.first_child_at_call = ($null -ne $fc)
    $w0 = [DmkLazy]::Count3($root, $cap, $hardDeadline)
    $n0 = [int]$w0[0]
    $out.t0_ms = $sw.ElapsedMilliseconds
    $out.t0_nodes = $n0
    $out.t0_buttons = [int]$w0[1]
    $out.t0_docs = [int]$w0[2]
    $out.t0_edit = [int]$w0[3]
    $out.t0_depth = [int]$w0[4]
    $out.t0_meta = [DmkLazy]::Meta($root)
    if ($n0 -ge 3) {
        $out.first_child_ms = $sw.ElapsedMilliseconds
        $out.first_3_ms = $sw.ElapsedMilliseconds
        $out.reached = $true
        $out.deadline_nodes = $n0
        $out.final_nodes = $n0
        $out.final_buttons = $out.t0_buttons
        $out.final_docs = $out.t0_docs
    } else {
        $tStart = $sw.ElapsedMilliseconds
        while ($true) {
            $el = $sw.ElapsedMilliseconds - $tStart
            $w = [DmkLazy]::Count3($root, $cap, $hardDeadline)
            $n = [int]$w[0]
            $out.timeline += , @($el, $n)
            if ($n -ge 2 -and $null -eq $out.first_child_ms) { $out.first_child_ms = $el }
            if ($n -ge 3) {
                $out.first_3_ms = $el
                $out.reached = ($el -le $DeadlineMs)
                $out.deadline_nodes = $n
                # keep watching to the deadline so the reported tree is the settled one, not the first blip
                Start-Sleep -Milliseconds 300
                $wf = [DmkLazy]::Count3($root, $cap, $hardDeadline)
                $out.final_nodes = [int]$wf[0]
                $out.final_buttons = [int]$wf[1]
                $out.final_docs = [int]$wf[2]
                break
            }
            if ($el -ge ($DeadlineMs + 1500)) {
                $out.deadline_nodes = $n
                $out.final_nodes = $n
                break
            }
            Start-Sleep -Milliseconds $PollMs
        }
    }
    $out.title_after = [DmkLazy]::TitleOf($h)
} catch {
    $out.error = '' + $_.Exception.GetType().Name + ': ' + $_.Exception.Message
}

$out.elapsed_ms = $sw.ElapsedMilliseconds
$out.timeline = ($out.timeline | ForEach-Object { $_[0].ToString() + ':' + $_[1].ToString() }) -join ','
[Console]::WriteLine($(ConvertTo-Json -InputObject $out -Compress -Depth 6))
