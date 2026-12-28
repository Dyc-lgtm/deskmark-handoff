# text-png.ps1 -- draw a known string into a PNG so the OCR leg (H-7) has ground truth to score against.
# Kept separate from make-png.ps1 (that one draws flat colour blocks for the ZIP leg).
# Encoding rule (DM-011): UTF-8 BOM + CRLF + pure ASCII source; the text itself comes in as a parameter.
[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)][string]$File,
    [Parameter(Mandatory = $true)][string]$Text,
    [int]$FontSize = 20,
    [int]$Width = 0,
    [int]$Height = 0,
    [string]$Family = 'Segoe UI'
)

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
Add-Type -AssemblyName System.Drawing

if (-not ('DeskMarkTextCap' -as [type])) {
    Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class DeskMarkTextCap {
    [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
}
'@
}
[void][DeskMarkTextCap]::SetProcessDPIAware()

$font = New-Object System.Drawing.Font($Family, [float]$FontSize, [System.Drawing.FontStyle]::Regular, [System.Drawing.GraphicsUnit]::Pixel)
$tmp = New-Object System.Drawing.Bitmap 8, 8
$tg = [System.Drawing.Graphics]::FromImage($tmp)
$need = $tg.MeasureString($Text, $font)
$w = $Width
$h = $Height
if ($w -le 0) { $w = [int][Math]::Ceiling($need.Width) + 24 }
if ($h -le 0) { $h = [int][Math]::Ceiling($need.Height) + 24 }
$tg.Dispose()
$tmp.Dispose()

$bmp = New-Object System.Drawing.Bitmap($w, $h)
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.Clear([System.Drawing.Color]::White)
# Same antialiasing setting the shipped capture path produces on screen text, so recall is measured on a fair image.
$g.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::AntiAlias
$brush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 20, 20, 20))
[void]$g.DrawString($Text, $font, $brush, 12, 10)
$g.Dispose()
$dir = Split-Path -Parent $File
if ($dir -and -not (Test-Path -LiteralPath $dir)) { New-Item -ItemType Directory -Force -Path $dir | Out-Null }
$bmp.Save($File, [System.Drawing.Imaging.ImageFormat]::Png)
$bmp.Dispose()
$font.Dispose()

Write-Output ('{"file":"' + (Split-Path -Leaf $File) + '","w":' + $w + ',"h":' + $h + ',"chars":' + $Text.Length + '}')
