# probe-png.ps1 -- read one pixel back out of a PNG so a live test can prove the grab is not a lie.
# Used by tests/live-capture.cjs. Encoding rule (DM-011): UTF-8 BOM + CRLF + pure ASCII.
[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)][string]$File,
    [int]$X = -1,
    [int]$Y = -1
)

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
Add-Type -AssemblyName System.Drawing

if (-not (Test-Path -LiteralPath $File)) { throw 'E_NO_SUCH_PNG' }
$bmp = [System.Drawing.Bitmap]::FromFile($File)
try {
    if ($X -lt 0 -or $Y -lt 0) {
        $px = [int]($bmp.Width / 2)
        $py = [int]($bmp.Height / 2)
    } else {
        $px = [math]::Min($X, $bmp.Width - 1)
        $py = [math]::Min($Y, $bmp.Height - 1)
    }
    $c = $bmp.GetPixel($px, $py)
    $out = [ordered]@{
        w = [int]$bmp.Width
        h = [int]$bmp.Height
        x = $px
        y = $py
        r = [int]$c.R
        g = [int]$c.G
        b = [int]$c.B
        a = [int]$c.A
    }
    Write-Output ($out | ConvertTo-Json -Compress)
} finally {
    $bmp.Dispose()
}
