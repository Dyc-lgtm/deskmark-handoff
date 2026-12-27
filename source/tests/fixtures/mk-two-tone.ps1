# mk-two-tone.ps1 -- write a PNG that is half pure black / half pure white, so a live test can prove the
# pixel probe itself can see before trusting any reading it produces (a broken probe certifies nothing).
# Used by tests/live-overlay.cjs. Encoding rule (DM-011): UTF-8 BOM + CRLF + pure ASCII.
[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)][string]$File,
    [int]$W = 200,
    [int]$H = 100
)

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
Add-Type -AssemblyName System.Drawing

$dir = Split-Path -Parent $File
if ($dir -and -not (Test-Path -LiteralPath $dir)) { New-Item -ItemType Directory -Force -Path $dir | Out-Null }
$bmp = New-Object System.Drawing.Bitmap($W, $H)
try {
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    try {
        $black = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::Black)
        $white = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::White)
        try {
            $half = [int]($W / 2)
            $g.FillRectangle($black, 0, 0, $half, $H)
            $g.FillRectangle($white, $half, 0, ($W - $half), $H)
        } finally {
            $black.Dispose()
            $white.Dispose()
        }
    } finally {
        $g.Dispose()
    }
    $bmp.Save($File, [System.Drawing.Imaging.ImageFormat]::Png)
    $expect = [int]$half * [int]$H
    Write-Output (@{
        file = $File
        w = [int]$W
        h = [int]$H
        expectTotal = ([int]$W * [int]$H)
        expectDark = $expect
        expectBright = ([int]$W - [int]$half) * [int]$H
    } | ConvertTo-Json -Compress)
} finally {
    $bmp.Dispose()
}
