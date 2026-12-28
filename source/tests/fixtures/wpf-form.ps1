# wpf-form.ps1 -- a WPF window we own, with REAL AutomationIds, so the "modern framework" family is testable
# without touching the user's running apps. Round-1 lesson: this box's WinForms fills AutomationId with the HWND
# (exact tier unreachable), and WindowsApps targets need elevation. WPF emits genuine AutomationId/Name/ClassName,
# which is exactly what R2-6 asks for.
# Same command-file protocol as sandbox-form.ps1: each new content applies a real perturbation and re-emits rects.
# Rects are self-reported in PHYSICAL screen pixels (Visual.PointToScreen), independent of the probe,
# so experiment truth never depends on what our own probe claims to have seen.
# Encoding rule (DM-011): UTF-8 BOM + CRLF + pure ASCII.
[CmdletBinding()]
param(
    [string]$DoneFile = '',
    [string]$CmdFile = '',
    [int]$TimeoutMs = 180000,
    # Parent-death guard, same reason as sandbox-form.ps1: a leftover window is the user's screen, not ours.
    [int]$ParentPid = 0,
    [int]$RaiseMs = 150,
    [int]$Left = 420,
    [int]$Top = 340,
    [int]$Width = 640,
    [int]$Height = 420,
    [string]$Title = 'DeskMark WPF sandbox'
)

[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$ErrorActionPreference = 'Stop'

Add-Type -ReferencedAssemblies @(
    '<windir>\Microsoft.NET\Framework64\v4.0.30319\WPF\PresentationFramework.dll',
    '<windir>\Microsoft.NET\Framework64\v4.0.30319\WPF\PresentationCore.dll',
    '<windir>\Microsoft.NET\Framework64\v4.0.30319\WPF\WindowsBase.dll',
    'System.Xaml'
) -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Windows;
using System.Windows.Automation;
using System.Windows.Controls;
using System.Windows.Interop;
using System.Windows.Media;

public static class DmkWpf
{
    [StructLayout(LayoutKind.Sequential)] public struct RECT { public int L, T, R, B; }
    [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
    [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int cx, int cy, uint flags);

    public static Window Win;
    public static IntPtr Hwnd;
    public static TextBlock Hint;
    public static TextBox Edit;
    public static Dictionary<string, FrameworkElement> Parts = new Dictionary<string, FrameworkElement>();

    private static T Reg<T>(string id, T el) where T : FrameworkElement
    {
        // Set both: AutomationId is what UIA reports as the stable identity, and it must NOT be the HWND
        // (that is the WinForms defect that made the exact tier unreachable in round 1).
        AutomationProperties.SetAutomationId(el, id);
        Parts[id] = el;
        return el;
    }

    private static Button Btn(string id, string text, string aid)
    {
        var b = new Button { Content = text, Margin = new Thickness(4), Padding = new Thickness(6, 2, 6, 2), Height = 26 };
        AutomationProperties.SetName(b, text);
        AutomationProperties.SetAutomationId(b, aid);
        return Reg(id, b);
    }

    // The five identical buttons are the deliberate collision probe: same Name, same AutomationId, same class --
    // only the sibling index separates them.
    public static Window Make()
    {
        var root = new Grid { Margin = new Thickness(10) };
        var outer = new DockPanel { LastChildFill = true };
        var panel = Reg("panel", new StackPanel());
        DockPanel.SetDock(panel, Dock.Top);
        AutomationProperties.SetAutomationId(panel, "panelMain");

        var submit = Btn("btn", "Submit order", "btnSubmit");
        Edit = Reg("edit", new TextBox { Text = "", Margin = new Thickness(4), Height = 24 });
        AutomationProperties.SetAutomationId(Edit, "editNote");
        Hint = Reg("label", new TextBlock { Text = "draft-7 pending", Margin = new Thickness(4), FontSize = 12 });
        AutomationProperties.SetAutomationId(Hint, "hintText");

        panel.Children.Add(submit);
        panel.Children.Add(Edit);
        panel.Children.Add(Hint);
        for (int i = 0; i < 5; i += 1) panel.Children.Add(Btn("dup" + i, "Delete", "dupBtn"));

        // Three more control kinds so the R2-6 sample is 15 controls and is not "fifteen buttons": a checkbox,
        // a combobox and a listbox each expose different patterns and different provider quirks.
        var check = Reg("check", new CheckBox { Content = "attach screenshot", Margin = new Thickness(4), IsChecked = true });
        AutomationProperties.SetAutomationId(check, "chkAttach");
        panel.Children.Add(check);
        var combo = Reg("combo", new ComboBox { Margin = new Thickness(4), Height = 24, SelectedIndex = 0 });
        AutomationProperties.SetAutomationId(combo, "cmbPriority");
        combo.Items.Add("high");
        combo.Items.Add("low");
        panel.Children.Add(combo);
        var list = Reg("list", new ListBox { Margin = new Thickness(4), Height = 48 });
        AutomationProperties.SetAutomationId(list, "listQueue");
        list.Items.Add("queued: receipt-88.pdf");
        list.Items.Add("queued: badge-04.png");
        panel.Children.Add(list);

        var row = Reg("row", new WrapPanel { Margin = new Thickness(4) });
        AutomationProperties.SetAutomationId(row, "rowFiles");
        row.Children.Add(Btn("fileA", "orders-1427.pdf", "fileA"));
        row.Children.Add(Btn("fileB", "invoice-90127.pdf", "fileB"));

        outer.Children.Add(panel);
        outer.Children.Add(row);
        root.Children.Add(outer);

        var w = new Window
        {
            Title = "wpf spike",
            Width = 640,
            Height = 420,
            Left = 420,
            Top = 340,
            WindowStartupLocation = WindowStartupLocation.Manual,
            Content = root,
            ShowInTaskbar = true
        };
        Win = w;
        return w;
    }

    public static long LastRaise = 0;

    // HWND_TOPMOST(-1) puts us in the topmost band; HWND_TOP(0) then moves us to the head of that band.
    // The second call is not cosmetic: re-asserting -1 on an already-topmost window does not re-order it,
    // so a neighbour that is also topmost stays above us forever (measured in r26 run8: bit set, points lost).
    public static void Raise()
    {
        if (Hwnd == IntPtr.Zero) return;
        SetWindowPos(Hwnd, new IntPtr(-1), 0, 0, 0, 0, 0x0002 | 0x0001 | 0x0040);
        SetWindowPos(Hwnd, new IntPtr(0), 0, 0, 0, 0, 0x0002 | 0x0001 | 0x0040);
        LastRaise = Environment.TickCount;
    }

    public static void AttachHwnd()
    {
        Hwnd = new WindowInteropHelper(Win).Handle;
    }

    // Returns "x,y,w,h" in physical screen pixels. PointToScreen already lands in device pixels
    // (it walks PresentationSource.TransformToDevice itself), and it refuses an element that is not
    // wired into a visual tree -- so an un-laid-out part is reported as "" instead of a fake 0x0 box
    // that would aim the probe at screen origin and read explorer.exe.
    public static string RectOf(FrameworkElement el)
    {
        if (el == null) return "";
        if (el.ActualWidth <= 0 || el.ActualHeight <= 0) return "";
        try
        {
            Point a = el.PointToScreen(new Point(0, 0));
            Point b = el.PointToScreen(new Point(el.ActualWidth, el.ActualHeight));
            int x = (int)Math.Round(a.X);
            int y = (int)Math.Round(a.Y);
            int w = (int)Math.Round(b.X - a.X);
            int h = (int)Math.Round(b.Y - a.Y);
            if (w <= 0 || h <= 0) return "";
            return x + "," + y + "," + w + "," + h;
        }
        catch (Exception) { return ""; }
    }

    public static string WindowRect()
    {
        RECT r;
        if (!GetWindowRect(Hwnd, out r)) return "";
        return r.L + "," + r.T + "," + (r.R - r.L) + "," + (r.B - r.T);
    }
}
'@

$script:seq = 0
$script:ready = $false
$script:readyTicks = 0

function Emit-Line
{
    $parts = @()
    $skipped = @()
    foreach ($kv in [DmkWpf]::Parts.GetEnumerator()) {
        $r = [DmkWpf]::RectOf($kv.Value)
        if ($r -eq '') { $skipped += $kv.Key; continue }
        $xy = $r -split ','
        $parts += [ordered]@{ id = $kv.Key; rect = [ordered]@{ x = [int]$xy[0]; y = [int]$xy[1]; w = [int]$xy[2]; h = [int]$xy[3] } }
    }
    $parts = $parts | Sort-Object { $_.id }
    $wr = [DmkWpf]::WindowRect() -split ','
    $obj = [ordered]@{
        seq    = $script:seq
        handle = [long][DmkWpf]::Hwnd
        framework = 'WPF'
        window = [ordered]@{ x = [int]$wr[0]; y = [int]$wr[1]; w = [int]$wr[2]; h = [int]$wr[3] }
        title  = [string][DmkWpf]::Win.Title
        parts  = @($parts)
        skipped = (@(([DmkWpf]::Parts.Keys | Where-Object { $skipped -contains $_ }) | Sort-Object) -join ',')
    }
    [Console]::WriteLine($(ConvertTo-Json -InputObject $obj -Compress -Depth 6))
}

# Windows PowerShell 5.1 console hosts are STA, so the Window can be created on this thread directly.
$win = [DmkWpf]::Make()
$win.Topmost = $true
$win.Title = $Title
$win.Left = $Left
$win.Top = $Top
$win.Width = $Width
$win.Height = $Height

# The fixture runs on a bare runspace: there is no Application object, so Window.Close() alone leaves
# Dispatcher.Run() pumping forever and -TimeoutMs never releases the window. Shut the dispatcher down too.
function Close-Window
{
    try { $timer.Stop() } catch { }
    try { [DmkWpf]::Win.Close() } catch { }
    [System.Windows.Threading.Dispatcher]::CurrentDispatcher.InvokeShutdown()
}

$timer = New-Object System.Windows.Threading.DispatcherTimer
$timer.Interval = [TimeSpan]::FromMilliseconds(150)
$lastCmd = ''
$script:lastParent = 0

$timer.Add_Tick({
    if ($ParentPid -gt 0 -and (([Environment]::TickCount - $script:lastParent) -ge 500)) {
        $script:lastParent = [Environment]::TickCount
        if (-not (Get-Process -Id $ParentPid -ErrorAction SilentlyContinue)) {
            $timer.Stop()
            Close-Window
            return
        }
    }
    if ($RaiseMs -gt 0 -and (([Environment]::TickCount - [DmkWpf]::LastRaise) -ge $RaiseMs -or [DmkWpf]::LastRaise -eq 0)) {
        [DmkWpf]::Raise()
    }
    # The first ContentRendered pass can still report an un-measured tree (every rect 0x0), and a 0x0 part turns
    # the sample point into "screen origin" -- the probe then describes explorer.exe and every reading is junk.
    # So emit only once layout has real sizes, and fail loudly after a bounded wait instead of parking the harness.
    if (-not $script:ready) {
        [DmkWpf]::Win.UpdateLayout()
        $content = [DmkWpf]::Win.Content
        $script:readyTicks += 1
        if ([DmkWpf]::Hwnd -ne [IntPtr]::Zero -and $content -ne $null -and $content.ActualWidth -gt 0 -and $content.ActualHeight -gt 0) {
            $script:ready = $true
            $script:seq += 1
            Emit-Line
        } elseif ($script:readyTicks -gt 40) {
            [Console]::WriteLine($(ConvertTo-Json -InputObject ([ordered]@{ seq = -1; error = 'E_WPF_NOT_LAYED_OUT' }) -Compress))
            $timer.Stop()
            Close-Window
            return
        }
    }
    if ($DoneFile -and (Test-Path -LiteralPath $DoneFile)) {
        $timer.Stop()
        Close-Window
        return
    }
    if ($CmdFile -and (Test-Path -LiteralPath $CmdFile)) {
        # Read as UTF-8: the harness writes CJK titles here and the default encoding turns them into mojibake,
        # which then masquerades as "the title change did nothing".
        $cmd = ''
        try { $cmd = [string](Get-Content -LiteralPath $CmdFile -Raw -Encoding UTF8 -ErrorAction Stop) } catch { $cmd = '' }
        $cmd = $cmd.Trim()
        if ($cmd -and ($cmd -ne $lastCmd)) {
            $lastCmd = $cmd
            $bits = $cmd -split '\s+', 2
            $verb = $bits[0].ToLowerInvariant()
            $arg = ''
            if ($bits.Count -gt 1) { $arg = $bits[1] }
            try {
                if ($verb -eq 'title') {
                    [DmkWpf]::Win.Title = $arg
                } elseif ($verb -eq 'move') {
                    $xy = $arg -split '\s+'
                    [DmkWpf]::Win.Left = [int]$xy[0]
                    [DmkWpf]::Win.Top = [int]$xy[1]
                } elseif ($verb -eq 'size') {
                    $wh = $arg -split '\s+'
                    [DmkWpf]::Win.Width = [int]$wh[0]
                    [DmkWpf]::Win.Height = [int]$wh[1]
                } elseif ($verb -eq 'label') {
                    [DmkWpf]::Hint.Text = $arg
                } elseif ($verb -eq 'edit') {
                    [DmkWpf]::Edit.Text = $arg
                } elseif ($verb -eq 'quit') {
                    $timer.Stop()
                    Close-Window
                    return
                }
            } catch {
                [Console]::WriteLine($(ConvertTo-Json -InputObject ([ordered]@{ seq = $script:seq; error = ("" + $_.Exception.Message) }) -Compress))
            }
            $script:seq += 1
            [DmkWpf]::Win.UpdateLayout()
            Emit-Line
        }
    }
    if ($sw.ElapsedMilliseconds -gt $TimeoutMs) {
        $timer.Stop()
        Close-Window
    }
})

$win.Add_ContentRendered({ [DmkWpf]::AttachHwnd() })
$win.Add_Closed({ try { $timer.Stop() } catch { } })

$sw = [System.Diagnostics.Stopwatch]::StartNew()
$timer.Start()
$win.Show()
[System.Windows.Threading.Dispatcher]::Run()
