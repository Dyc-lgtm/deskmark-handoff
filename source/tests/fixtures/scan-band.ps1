# scan-band.ps1 -- count bright/dark pixels inside a band of a PNG, so a live test can prove the pick
# layer really painted its hint and really dimmed what is underneath. Encoding rule (DM-011): BOM + CRLF + ASCII.
# Naming rule: PowerShell variables are case-INSENSITIVE, so a counter called $dark silently overwrites the
# -Dark threshold (measured 12-27: dark stayed 0 and bright became a self-referential count). Counters use n*.
[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)][string]$File,
    [int]$X = 0,
    [int]$Y = 0,
    [int]$W = -1,
    [int]$H = -1,
    [int]$Bright = 170,
    [int]$Dark = 40
)

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
Add-Type -AssemblyName System.Drawing

if (-not (Test-Path -LiteralPath $File)) { throw 'E_NO_SUCH_PNG' }
$bmp = [System.Drawing.Bitmap]::FromFile($File)
try {
    $x0 = [math]::Max(0, $X)
    $y0 = [math]::Max(0, $Y)
    $x1 = if ($W -gt 0) { [math]::Min($bmp.Width, $x0 + $W) } else { $bmp.Width }
    $y1 = if ($H -gt 0) { [math]::Min($bmp.Height, $y0 + $H) } else { $bmp.Height }
    $nBright = 0
    $nDark = 0
    $total = 0
    $sumR = 0
    $sumG = 0
    $sumB = 0
    for ($py = $y0; $py -lt $y1; $py++) {
        for ($px = $x0; $px -lt $x1; $px++) {
            $c = $bmp.GetPixel($px, $py)
            $total++
            $sumR += [int]$c.R
            $sumG += [int]$c.G
            $sumB += [int]$c.B
            if ([int]$c.R -ge $Bright -and [int]$c.G -ge $Bright -and [int]$c.B -ge $Bright) { $nBright++ }
            if ([int]$c.R -le $Dark -and [int]$c.G -le $Dark -and [int]$c.B -le $Dark) { $nDark++ }
        }
    }
    if ($total -eq 0) { throw 'E_EMPTY_BAND' }
    $out = [ordered]@{
        w = [int]$bmp.Width
        h = [int]$bmp.Height
        band = [ordered]@{ x = $x0; y = $y0; w = ($x1 - $x0); h = ($y1 - $y0) }
        total = $total
        bright = $nBright
        dark = $nDark
        brightAt = $Bright
        darkAt = $Dark
        avgR = [int]($sumR / $total)
        avgG = [int]($sumG / $total)
        avgB = [int]($sumB / $total)
    }
    Write-Output ($out | ConvertTo-Json -Compress)
} finally {
    $bmp.Dispose()
}
