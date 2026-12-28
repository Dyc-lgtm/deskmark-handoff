# ocr-probe.ps1 -- feasibility leg for H-7: can zero-install WinRT OCR run from PowerShell 5.1?
# Prints JSON: language packs, engine created, recognized text, timing. No product code depends on this.
# Encoding rule (DM-011): UTF-8 BOM + CRLF + pure ASCII.
[CmdletBinding()]
param(
    [string]$Path = '',
    [int]$Repeat = 1,
    # TryCreateFromUserProfileLanguages resolves to en-US on this box even though zh-Hans-CN is
    # installed, so Chinese text needs an explicit engine or the recall number is meaningless.
    [string]$Lang = ''
)

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)

$result = [ordered]@{ ok = $false; stage = 'start' }
try {
    $result['stage'] = 'load'
    Add-Type -AssemblyName System.Runtime.WindowsRuntime
    [Windows.Media.Ocr.OcrEngine, Windows.Foundation.UniversalApiContract, ContentType = WindowsRuntime] | Out-Null
    [Windows.Graphics.Imaging.BitmapDecoder, Windows.Foundation.UniversalApiContract, ContentType = WindowsRuntime] | Out-Null
    [Windows.Storage.StorageFile, Windows.Storage, ContentType = WindowsRuntime] | Out-Null
    [Windows.Graphics.Imaging.SoftwareBitmap, Windows.Graphics.Imaging, ContentType = WindowsRuntime] | Out-Null

    $script:asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
        $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
    })[0]
    function Await($op, $type) {
        $m = $script:asTaskGeneric.MakeGenericMethod($type)
        $t = $m.Invoke($null, @($op))
        [void]$t.Wait(-1)
        return $t.Result
    }

    $result['stage'] = 'languages'
    $langs = @([Windows.Media.Ocr.OcrEngine]::AvailableRecognizerLanguages | ForEach-Object { $_.LanguageTag })
    $result['availableLanguages'] = $langs
    $result['hasZh'] = [bool]($langs -match '^zh')
    $result['hasEn'] = [bool]($langs -match '^en')

    $result['stage'] = 'engine'
    $engine = $null
    if ($Lang) {
        $result['langRequested'] = $Lang
        try {
            $cult = New-Object Windows.Globalization.Language($Lang)
            $engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage($cult)
        } catch {
            $result['langError'] = $_.Exception.Message
        }
    }
    if ($null -eq $engine) { $engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages() }
    if ($null -eq $engine) {
        $result['engine'] = 'null'
        Write-Output ($result | ConvertTo-Json -Compress -Depth 6)
        exit 0
    }
    $result['engine'] = [string]$engine.RecognizerLanguage.LanguageTag

    if (-not $Path -or -not (Test-Path -LiteralPath $Path)) {
        $result['stage'] = 'no-image'
        Write-Output ($result | ConvertTo-Json -Compress -Depth 6)
        exit 0
    }

    $result['stage'] = 'recognize'
    $times = @()
    $text = ''
    $lines = @()
    for ($i = 0; $i -lt $Repeat; $i++) {
        $sw = [System.Diagnostics.Stopwatch]::StartNew()
        $file = Await ([Windows.Storage.StorageFile]::GetFileFromPathAsync($Path)) ([Windows.Storage.StorageFile])
        $stream = Await ($file.OpenAsync([Windows.Storage.FileAccessMode]::Read)) ([Windows.Storage.Streams.IRandomAccessStream])
        $decoder = Await ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
        $bmp = Await ($decoder.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
        $ocr = Await ($engine.RecognizeAsync($bmp)) ([Windows.Media.Ocr.OcrResult])
        $sw.Stop()
        $times += [int]$sw.ElapsedMilliseconds
        $text = [string]$ocr.Text
        $lines = @($ocr.Lines | ForEach-Object { [string]$_.Text })
    }
    $result['ok'] = $true
    $result['ms'] = $times
    $result['text'] = $text
    $result['lines'] = $lines
    $result['pixelSize'] = $bmp.PixelWidth.ToString() + 'x' + $bmp.PixelHeight.ToString()
} catch {
    $result['error'] = $_.Exception.GetType().FullName + ' :: ' + $_.Exception.Message
    if ($result.Contains('stage') -eq $false) { $result['stage'] = 'unknown' }
}
Write-Output ($result | ConvertTo-Json -Compress -Depth 6)
