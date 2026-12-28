# dhash.ps1 -- perceptual hash (dHash 8x8 -> 16 hex chars) of an image or a crop of it.
# Experiment leg for H-10: does a window-relative visual hash survive a move and a +/-15% resize,
# and how does it behave on a flat colour block (expected: degenerate, so it must never stand alone).
# Encoding rule (DM-011): UTF-8 BOM + CRLF + pure ASCII.
[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)][string]$Path,
    [int]$X = -1,
    [int]$Y = -1,
    [int]$W = 0,
    [int]$H = 0,
    [switch]$Flat
)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing

if (-not (Test-Path -LiteralPath $Path)) {
    Write-Output '{"error":"E_NO_FILE"}'
    exit 0
}

$sw = [System.Diagnostics.Stopwatch]::StartNew()
$src = New-Object System.Drawing.Bitmap([string]$Path)
$srcRect = New-Object System.Drawing.Rectangle(0, 0, $src.Width, $src.Height)
if ($X -ge 0 -and $Y -ge 0 -and $W -gt 0 -and $H -gt 0) {
    $cx = [Math]::Max(0, $X); $cy = [Math]::Max(0, $Y)
    $cw = [Math]::Min($W, $src.Width - $cx); $ch = [Math]::Min($H, $src.Height - $cy)
    if ($cw -le 0 -or $ch -le 0) { Write-Output '{"error":"E_CROP_OUT_OF_BOUNDS"}'; exit 0 }
    $srcRect = New-Object System.Drawing.Rectangle($cx, $cy, $cw, $ch)
}

$small = New-Object System.Drawing.Bitmap 9, 8
$g = [System.Drawing.Graphics]::FromImage($small)
$g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
$g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
[void]$g.DrawImage($src, (New-Object System.Drawing.Rectangle(0, 0, 9, 8)), $srcRect, [System.Drawing.GraphicsUnit]::Pixel)
$g.Dispose()

$gray = New-Object 'int[,]' 9, 8
$flatSet = @{}
for ($yy = 0; $yy -lt 8; $yy++) {
    for ($xx = 0; $xx -lt 9; $xx++) {
        $p = $small.GetPixel($xx, $yy)
        $v = [int](($p.R + $p.G + $p.B) / 3)
        $gray[$xx, $yy] = $v
        $flatSet[($p.R.ToString() + ',' + $p.G.ToString() + ',' + $p.B.ToString())] = 1
    }
}
$small.Dispose()
$src.Dispose()

$hex = ''
for ($yy = 0; $yy -lt 8; $yy++) {
    $row = 0
    for ($xx = 0; $xx -lt 8; $xx++) {
        if ($gray[$xx, $yy] -gt $gray[($xx + 1), $yy]) { $row = $row -bor (1 -shl (7 - $xx)) }
    }
    $hex += $row.ToString('x2')
}
$distinct = $flatSet.Count
$out = [ordered]@{
    path = (Split-Path -Leaf $Path)
    crop = $srcRect.X.ToString() + ',' + $srcRect.Y.ToString() + ',' + $srcRect.Width.ToString() + 'x' + $srcRect.Height.ToString()
    dhash = $hex
    flatColors = $distinct
    solid = ($distinct -le 1)
    ms = [int]$sw.ElapsedMilliseconds
}
if ($Flat) { $out['note'] = 'solid block: dHash is degenerate by construction' }
Write-Output ($out | ConvertTo-Json -Compress -Depth 6)
