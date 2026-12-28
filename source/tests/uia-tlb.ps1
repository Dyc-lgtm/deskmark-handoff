# uia-tlb.ps1 -- Derive UIA3 COM vtable order from the machine instead of trusting headers/forums.
#
# Why this exists: uia3-com.ps1 declares IUIAutomation / IUIAutomationElement by hand, and a hand-declared
# interface is only correct if the method ORDER matches the real vtable. Online sources disagree: the SDK
# header (as reproduced by interop projects) interleaves the *BuildCache variants, while the widely pasted
# AutoIt definition groups them later -- those two put ElementFromPoint at different slots. A wrong slot that
# still returns S_OK is the dangerous case, so the order is read off this machine's type library.
#
# UIAutomationCore.dll carries a typelib resource (that is what VBA consumes). For an interface typeinfo,
# ITypeInfo::GetFuncDesc(i) walks members in declaration order and FUNCDESC.oVft is the byte offset of that
# method in the vtable, so slot = oVft / 8. Index order, oVft ladder and the TLB name pointer are all printed
# so their agreement is visible rather than assumed.
#
# Same interop rule as uia3-com.ps1: PowerShell hands an "out ITypeLib" back as System.__ComObject and then
# refuses to coerce it, so every typelib call lives in C# and only plain objects cross back.
#
# Usage: powershell -File tests/uia-tlb.ps1 [-OutFile var/out/r21/tlb.json] [-Interface IUIAutomation]
# Encoding rule (DM-011): UTF-8 BOM + CRLF + pure ASCII.
[CmdletBinding()]
param(
    [string]$OutFile = '',
    [string]$DllPath = '<windir>\System32\uiautomationcore.dll',
    [string]$Interface = ''
)

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)

if (-not ('DmkTlb' -as [type])) {
    Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Runtime.InteropServices.ComTypes;

public static class DmkTlb
{
    [DllImport("oleaut32.dll", PreserveSig = false)]
    private static extern void LoadTypeLibEx(
        [MarshalAs(UnmanagedType.LPWStr)] string file, int regKind,
        [MarshalAs(UnmanagedType.Interface)] out ITypeLib ppTLib);

    // FUNCDESC on x64: memid int32 @0, lpszName pointer @8, then the int/word block holding oVft.
    // Which 16-bit word is oVft is not guessed: candidates are reported and the +8 ladder picks itself.
    private static List<Dictionary<string, object>> Funcs(ITypeInfo ti)
    {
        List<Dictionary<string, object>> r = new List<Dictionary<string, object>>();
        for (int i = 0; i < 400; i += 1)
        {
            IntPtr p;
            try { ti.GetFuncDesc(i, out p); }
            catch (Exception) { break; }
            if (p == IntPtr.Zero) break;
            Dictionary<string, object> e = new Dictionary<string, object>();
            try
            {
                int memid = Marshal.ReadInt32(p, 0);
                string name = Marshal.PtrToStringUni(Marshal.ReadIntPtr(p, 8));
                if (string.IsNullOrEmpty(name))
                {
                    string n2, d2, f2;
                    int c2;
                    try { ti.GetDocumentation(memid, out n2, out d2, out c2, out f2); name = n2; }
                    catch (Exception) { }
                }
                e["index"] = i;
                e["memid"] = memid;
                e["name"] = name;
                e["w30"] = (int)Marshal.ReadInt16(p, 30);
                e["w32"] = (int)Marshal.ReadInt16(p, 32);
                e["w34"] = (int)Marshal.ReadInt16(p, 34);
                e["w36"] = (int)Marshal.ReadInt16(p, 36);
                e["w38"] = (int)Marshal.ReadInt16(p, 38);
                e["slot"] = ((int)Marshal.ReadInt16(p, 36)) / 8;
            }
            catch (Exception ex) { e["error"] = ex.Message; }
            try { ti.ReleaseFuncDesc(p); } catch (Exception) { }
            r.Add(e);
        }
        return r;
    }

    public static Dictionary<string, object> Report(string path, string only)
    {
        Dictionary<string, object> top = new Dictionary<string, object>();
        top["ptrSize"] = IntPtr.Size;
        ITypeLib tl;
        try { LoadTypeLibEx(path, 0, out tl); }
        catch (Exception e)
        {
            top["error"] = "E_LOADTYPELIB " + e.Message;
            return top;
        }
        int n = tl.GetTypeInfoCount();
        top["typeInfoCount"] = n;
        List<string> allNames = new List<string>();
        List<Dictionary<string, object>> picked = new List<Dictionary<string, object>>();
        for (int i = 0; i < n; i += 1)
        {
            ITypeInfo ti;
            string name = "?" + i;
            string guid = "";
            try { tl.GetTypeInfo(i, out ti); }
            catch (Exception) { allNames.Add(name + " E_GETTYPEINFO"); continue; }
            try
            {
                string doc, file;
                int ctx;
                ti.GetDocumentation(-1, out name, out doc, out ctx, out file);
            }
            catch (Exception e) { name = "E_DOC " + e.Message; }
            IntPtr pAttr = IntPtr.Zero;
            try
            {
                ti.GetTypeAttr(out pAttr);
                // TYPEATTR.guid is field 0 on every SDK revision.
                guid = Marshal.PtrToStructure(pAttr, typeof(Guid)).ToString();
                try { ti.ReleaseTypeAttr(pAttr); } catch (Exception) { }
            }
            catch (Exception e) { guid = "E_ATTR " + e.Message; }
            allNames.Add(name);
            bool take = string.IsNullOrEmpty(only)
                ? (name == "IUIAutomation" || name == "IUIAutomationElement" || name == "IUIAutomationElementArray")
                : (name == only);
            if (!take) continue;
            Dictionary<string, object> d = new Dictionary<string, object>();
            d["name"] = name;
            d["guid"] = guid;
            d["typeinfoIndex"] = i;
            try { d["members"] = Funcs(ti); }
            catch (Exception e) { d["error"] = e.Message; }
            picked.Add(d);
        }
        top["allNames"] = allNames;
        top["interfaces"] = picked;
        return top;
    }
}
'@
}

$report = [DmkTlb]::Report($DllPath, $Interface)
$payload = [pscustomobject]$report | ConvertTo-Json -Depth 6
if ($OutFile) {
    $dir = Split-Path -Parent $OutFile
    if ($dir -and -not (Test-Path -LiteralPath $dir)) { New-Item -ItemType Directory -Path $dir -Force | Out-Null }
    Set-Content -LiteralPath $OutFile -Value $payload -Encoding UTF8
}
[Console]::WriteLine($payload)
