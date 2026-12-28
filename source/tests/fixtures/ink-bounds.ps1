# ink-bounds.ps1 -- where does the drawn text actually end inside a PNG?
# Purpose: settle whether the H-7 Chinese recall loss (67%) is OCR dropping glyphs or my fixture clipping them.
# Encoding rule (DM-011): UTF-8 BOM + CRLF + pure ASCII.
[CmdletBinding()]
param(
    # -File cannot bind a repeated array parameter, so take a semicolon-joined list and split it here.
    [Parameter(Mandatory = $true)][string]$Paths
)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
Add-Type -AssemblyName System.Drawing
$Path = $Paths -split ';'
foreach ($p in $Path) {
    if (-not (Test-Path -LiteralPath $p)) { Write-Output ($p + ' -> MISSING'); continue }
    $img = [System.Drawing.Bitmap]::FromFile((Resolve-Path -LiteralPath $p).Path)
    $iw = [int]$img.Width
    $ih = [int]$img.Height
    $minX = $iw; $maxX = -1; $minY = $ih; $maxY = -1; $dark = 0
    for ($y = 0; $y -lt $ih; $y += 1) {
        for ($x = 0; $x -lt $iw; $x += 1) {
            $c = $img.GetPixel($x, $y)
            if (([int]$c.R + [int]$c.G + [int]$c.B) -lt 400) {
                $dark += 1
                if ($x -lt $minX) { $minX = $x }
                if ($x -gt $maxX) { $maxX = $x }
                if ($y -lt $minY) { $minY = $y }
                if ($y -gt $maxY) { $maxY = $y }
            }
        }
    }
    $img.Dispose()
    Write-Output ([ordered]@{
        file = (Split-Path -Leaf $p)
        size = [string]$iw + 'x' + [string]$ih
        darkPx = $dark
        inkX = [string]$minX + '..' + [string]$maxX
        inkY = [string]$minY + '..' + [string]$maxY
        rightGap = [int]($iw - 1 - $maxX)
        touchesRight = [bool]($maxX -ge ($iw - 2))
    } | ConvertTo-Json -Compress)
}
