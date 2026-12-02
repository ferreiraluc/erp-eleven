# Native PDF -> raster -> installed Windows driver. Dot-sourcing never prints.
param([string]$Pdf, [string]$Printer, [string]$JobId)
$ErrorActionPreference = 'Stop'

function Initialize-DocumentRenderer {
    Add-Type -AssemblyName System.Drawing
    Add-Type -AssemblyName System.Runtime.WindowsRuntime
    if (-not ('ElevenDocumentPrinter' -as [type])) {
        Add-Type -ReferencedAssemblies System.Drawing -Path (Join-Path $PSScriptRoot 'Documentos.cs')
    }
}

function Wait-DocumentOperation($Operation, [Type]$ResultType) {
    $method = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
        $_.Name -eq 'AsTask' -and $_.IsGenericMethod -and $_.GetGenericArguments().Count -eq 1 -and
        $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
    } | Select-Object -First 1
    $task = $method.MakeGenericMethod($ResultType).Invoke($null, @($Operation))
    $task.GetAwaiter().GetResult()
}

function Wait-DocumentAction($Action) {
    $method = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
        $_.Name -eq 'AsTask' -and -not $_.IsGenericMethod -and $_.GetParameters().Count -eq 1 -and
        $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncAction'
    } | Select-Object -First 1
    $task = $method.Invoke($null, @($Action))
    $task.Wait()
}

function Convert-DocumentPdf([string]$Path, [string]$Directory) {
    Initialize-DocumentRenderer
    $length = (Get-Item -LiteralPath $Path).Length
    if ($length -lt 5 -or $length -gt 5242880) { throw 'PDF fora do limite.' }
    $fileType = [Windows.Storage.StorageFile, Windows.Storage, ContentType=WindowsRuntime]
    $pdfType = [Windows.Data.Pdf.PdfDocument, Windows.Data.Pdf, ContentType=WindowsRuntime]
    $file = Wait-DocumentOperation ($fileType::GetFileFromPathAsync([IO.Path]::GetFullPath($Path))) $fileType
    $document = Wait-DocumentOperation ($pdfType::LoadFromFileAsync($file)) $pdfType
    if ($document.PageCount -lt 1 -or $document.PageCount -gt 30) { throw 'PDF exige entre 1 e 30 paginas.' }
    New-Item -ItemType Directory -Path $Directory -Force | Out-Null
    $pages = New-Object 'Collections.Generic.List[ElevenDocumentPage]'
    $totalBytes = 0
    for ($i = 0; $i -lt $document.PageCount; $i++) {
        $page = $document.GetPage($i)
        $stream = [Windows.Storage.Streams.InMemoryRandomAccessStream, Windows.Storage.Streams, ContentType=WindowsRuntime]::new()
        try {
            $w = [double]$page.Size.Width; $h = [double]$page.Size.Height
            if ($w -le 0 -or $h -le 0 -or [double]::IsInfinity($w + $h) -or [double]::IsNaN($w + $h)) { throw 'Pagina invalida.' }
            # 300 dpi, bounded to one A4-sized raster. Oversized PDF pages shrink,
            # never allocate unbounded bitmaps. Pages are decoded one at a time.
            $scale = [Math]::Min(300.0 / 96.0, 3508.0 / [Math]::Max($w, $h))
            $options = [Windows.Data.Pdf.PdfPageRenderOptions, Windows.Data.Pdf, ContentType=WindowsRuntime]::new()
            $options.DestinationWidth = [uint32][Math]::Max(1, [Math]::Round($w * $scale))
            $options.DestinationHeight = [uint32][Math]::Max(1, [Math]::Round($h * $scale))
            Wait-DocumentAction ($page.RenderToStreamAsync($stream, $options))
            if ($stream.Size -gt 52428800) { throw 'Pagina renderizada excede o limite.' }
            $totalBytes += $stream.Size
            if ($totalBytes -gt 268435456) { throw 'Documento renderizado excede o limite.' }
            $stream.Seek(0)
            $method = [System.IO.WindowsRuntimeStreamExtensions].GetMethods() | Where-Object {
                $_.Name -eq 'AsStream' -and $_.GetParameters().Count -eq 1 -and
                $_.GetParameters()[0].ParameterType.Name -eq 'IRandomAccessStream'
            } | Select-Object -First 1
            $reader = $method.Invoke($null, @($stream))
            $target = Join-Path $Directory ("page-{0:D2}.png" -f $i)
            try {
                $output = [IO.File]::Open($target, 'Create', 'Write', 'None')
                try { $reader.CopyTo($output); $output.Flush($true) } finally { $output.Dispose() }
            } finally { $reader.Dispose() }
            $item = New-Object ElevenDocumentPage
            $item.Path = $target; $item.Width = $w * 100 / 96; $item.Height = $h * 100 / 96
            $pages.Add($item)
        } finally { $page.Dispose(); $stream.Dispose() }
    }
    return ,$pages.ToArray()
}

if ($MyInvocation.InvocationName -ne '.') {
    if (-not $Pdf -or -not $Printer -or -not $JobId) { exit 20 }
    $directory = "$Pdf.render"
    $printing = $false; $printDocument = $null
    try {
        [void][Guid]::Parse($JobId)
        # Finish every page before starting the only spooler job. A corrupt final
        # page cannot result in an unnoticed partial document.
        $pages = Convert-DocumentPdf $Pdf $directory
        $printDocument = [ElevenDocumentPrinter]::Create($Printer, $JobId, $pages)
        $printing = $true
        $printDocument.Print()
        exit 0 # Spooler acceptance, not proof of physical paper output.
    } catch {
        # Fixed exit codes contain no document data, paths or credentials.
        if ($printing) { exit 21 } else { exit 20 }
    } finally {
        if ($printDocument) { $printDocument.Dispose() }
        Remove-Item -LiteralPath $directory -Recurse -Force -ErrorAction SilentlyContinue
    }
}
