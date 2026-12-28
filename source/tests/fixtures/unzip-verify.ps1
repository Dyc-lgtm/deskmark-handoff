# unzip-verify.ps1 -- open our archive with the .NET BCL reader (not our own parser) and report what a third party sees.
# Used by tests/live-zip.cjs. Encoding rule (DM-011): UTF-8 BOM + CRLF + pure ASCII.
[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)][string]$Zip,
    [Parameter(Mandatory = $true)][string]$OutDir,
    [string]$Marker = '',
    [string]$PngName = ''
)

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
Add-Type -AssemblyName System.IO.Compression.FileSystem

if (-not (Test-Path -LiteralPath $Zip)) { throw 'E_NO_SUCH_ZIP' }
if (Test-Path -LiteralPath $OutDir) { Remove-Item -LiteralPath $OutDir -Recurse -Force }
New-Item -ItemType Directory -Force -Path $OutDir | Out-Null

$entries = @()
$archive = [System.IO.Compression.ZipFile]::OpenRead($Zip)
try {
    foreach ($e in $archive.Entries) {
        $entries += [ordered]@{ name = [string]$e.FullName; length = [int]$e.Length }
    }
} finally {
    $archive.Dispose()
}

# ExtractToDirectory is the path a normal user takes (right-click -> Extract All); it must not throw.
[System.IO.Compression.ZipFile]::ExtractToDirectory($Zip, $OutDir)

# Entries carry a top folder, so look recursively instead of assuming a flat layout.
$pngSha = ''
$pngSize = 0
if ($PngName) {
    $found = @(Get-ChildItem -LiteralPath $OutDir -Recurse -File -Filter $PngName)
    if ($found.Count -gt 0) {
        $pngPath = [string]$found[0].FullName
        $pngSize = [int]$found[0].Length
        $pngSha = [string]((Get-FileHash -LiteralPath $pngPath -Algorithm SHA256).Hash).ToLowerInvariant()
    }
}

$mdChars = 0
$markerHit = $false
$mdFound = @(Get-ChildItem -LiteralPath $OutDir -Recurse -File -Filter 'annotation.md')
if ($mdFound.Count -gt 0) {
    $text = [System.IO.File]::ReadAllText([string]$mdFound[0].FullName, [System.Text.Encoding]::UTF8)
    $mdChars = [int]$text.Length
    if ($Marker) { $markerHit = [bool]($text.Contains($Marker)) }
}

$out = [ordered]@{
    entries = $entries
    count = [int]$entries.Count
    pngSha256 = $pngSha
    pngSize = [int]$pngSize
    mdChars = [int]$mdChars
    markerHit = [bool]$markerHit
    files = @(Get-ChildItem -LiteralPath $OutDir -Recurse -File | ForEach-Object { $_.Name }) | Sort-Object
}
Write-Output ($out | ConvertTo-Json -Compress -Depth 5)
