# make-png.ps1 -- draw a bitmap we own so the ZIP live leg ships a real PNG, not a fake byte soup.
# Used by tests/live-zip.cjs. Encoding rule (DM-011): UTF-8 BOM + CRLF + pure ASCII.
[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)][string]$File,
    [int]$Width = 120,
    [int]$Height = 80,
    # "r,g,b" fills the whole canvas with one colour and stops there: the flat-block leg of H-10
    # needs a genuinely solid image, which the default drawing (rect + red pen) is not.
    [string]$Solid = ''
)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing

$bmp = New-Object System.Drawing.Bitmap($Width, $Height)
try {
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    try {
        $g.Clear([System.Drawing.Color]::White)
        if ($Solid) {
            $c = @($Solid.Split(',') | ForEach-Object { [int]$_ })
            $g.Clear([System.Drawing.Color]::FromArgb(255, $c[0], $c[1], $c[2]))
            $dir0 = Split-Path -Parent $File
            if ($dir0 -and -not (Test-Path -LiteralPath $dir0)) { New-Item -ItemType Directory -Force -Path $dir0 | Out-Null }
            $bmp.Save($File, [System.Drawing.Imaging.ImageFormat]::Png)
            Write-Output (@{ file = $File; w = [int]$bmp.Width; h = [int]$bmp.Height; solid = $Solid } | ConvertTo-Json -Compress)
            return
        }
        $brush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 0, 90, 200))
        try {
            $g.FillRectangle($brush, 10, 10, ($Width - 20), ($Height - 20))
        } finally {
            $brush.Dispose()
        }
        $pen = New-Object System.Drawing.Pen([System.Drawing.Color]::Red, 3)
        try {
            $g.DrawRectangle($pen, 10, 10, ($Width - 20), ($Height - 20))
        } finally {
            $pen.Dispose()
        }
    } finally {
        $g.Dispose()
    }
    $dir = Split-Path -Parent $File
    if ($dir -and -not (Test-Path -LiteralPath $dir)) { New-Item -ItemType Directory -Force -Path $dir | Out-Null }
    $bmp.Save($File, [System.Drawing.Imaging.ImageFormat]::Png)
    Write-Output (@{ file = $File; w = [int]$bmp.Width; h = [int]$bmp.Height } | ConvertTo-Json -Compress)
} finally {
    $bmp.Dispose()
}
