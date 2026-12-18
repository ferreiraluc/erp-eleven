$ErrorActionPreference = 'Stop'
& (Join-Path $PSScriptRoot 'FilaA4.Tests.ps1')
$source = Split-Path $PSScriptRoot -Parent
. (Join-Path $source 'Documentos.ps1')
. (Join-Path $source 'Impressao.ps1')
function Assert($condition, $message) { if (-not $condition) { throw $message } }

function New-DocumentFixture($Path, $Count = 2) {
    $kids = (0..($Count-1) | ForEach-Object { "$($_*2+3) 0 R" }) -join ' '
    $objects = @('<< /Type /Catalog /Pages 2 0 R >>', "<< /Type /Pages /Kids [$kids] /Count $Count >>")
    for ($i=0; $i -lt $Count; $i++) {
        $box = if ($i % 2 -eq 0) { '595.276 841.89' } else { '841.89 595.276' }
        $color = if ($i % 2 -eq 0) { '1 0 0' } else { '0 0 1' }
        $objects += "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 $box] /Resources << >> /Contents $($i*2+4) 0 R >>"
        $content = "$color rg 10 10 20 20 re f"
        $objects += "<< /Length $($content.Length) >>`nstream`n$content`nendstream"
    }
    $pdf = "%PDF-1.4`n"; $offsets = @()
    for ($i=0; $i -lt $objects.Count; $i++) { $offsets += $pdf.Length; $pdf += "$($i+1) 0 obj`n$($objects[$i])`nendobj`n" }
    $xref = $pdf.Length; $pdf += "xref`n0 $($objects.Count+1)`n0000000000 65535 f `n"
    foreach ($offset in $offsets) { $pdf += $offset.ToString('0000000000') + " 00000 n `n" }
    $pdf += "trailer`n<< /Size $($objects.Count+1) /Root 1 0 R >>`nstartxref`n$xref`n%%EOF`n"
    [IO.File]::WriteAllText($Path, $pdf, [Text.Encoding]::ASCII)
}

$root = Join-Path ([IO.Path]::GetTempPath()) ('eleven-documents-test-' + [Guid]::NewGuid())
New-Item -ItemType Directory -Path $root | Out-Null
try {
    # Real Windows PDF rendering only: no Print(), printer handles or print jobs.
    $pdf = Join-Path $root 'two-pages.pdf'
    New-DocumentFixture $pdf
    $pages = Convert-DocumentPdf $pdf (Join-Path $root 'raster')
    Assert ($pages.Count -eq 2) 'All PDF pages must be rendered in order'
    Assert ($pages[0].Width -lt $pages[0].Height -and $pages[1].Width -gt $pages[1].Height) 'Portrait/landscape lost'
    for ($i=0; $i -lt 2; $i++) {
        $image = [Drawing.Bitmap]::FromFile($pages[$i].Path)
        try {
            Assert ([Math]::Max($image.Width, $image.Height) -eq 3508) 'A4 raster must be bounded at 300 dpi'
            $pixel = $image.GetPixel(70, $image.Height-70)
            if ($i -eq 0) { Assert ($pixel.R -gt 200 -and $pixel.B -lt 50) 'First page content missing or flipped' }
            else { Assert ($pixel.B -gt 200 -and $pixel.R -lt 50) 'Second page content missing/reordered' }
            Assert ($image.GetPixel(70,70).R -gt 200) 'Page unexpectedly flipped'
        } finally { $image.Dispose() }
    }
    # Real out-of-process MTA PDF conversion, with no printer parameter or Print().
    $helper = (Join-Path $source 'Documentos.ps1').Replace("'", "''")
    $escaped = $pdf.Replace("'", "''")
    $command = ". '$helper'; " + '$pages = Convert-DocumentPdf ' + "'$escaped' '$escaped.light' 200 '$escaped.stage'; " + 'if ($pages.Count -ne 2) { exit 1 }; exit 0'
    $encoded = [Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($command))
    $testProcess = Start-Process -FilePath (Join-Path $PSHOME 'powershell.exe') -ArgumentList "-NoLogo -NoProfile -NonInteractive -MTA -ExecutionPolicy Bypass -EncodedCommand $encoded" -PassThru
    try {
        if (-not $testProcess.WaitForExit(45000)) { $testProcess.Kill(); throw 'MTA render timed out' }
        Assert ($testProcess.ExitCode -eq 0 -and (Get-A4Stage "$pdf.stage") -eq 'pagina-2') 'MTA progress lost'
    } finally { $testProcess.Dispose() }
    $light = [Drawing.Bitmap]::FromFile((Join-Path "$pdf.light" 'page-00.png'))
    try { Assert ($light.Height -ge 2337 -and $light.Height -le 2339) 'Incorrect light raster size' }
    finally { $light.Dispose() }
    $area = [Drawing.RectangleF]::new(20, 30, 787, 1109)
    $fit = [ElevenDocumentPrinter]::Fit(827, 1169, $area)
    Assert ($fit.Left -ge $area.Left -and $fit.Top -ge $area.Top -and $fit.Right -le $area.Right+0.1 -and $fit.Bottom -le $area.Bottom+0.1) 'Driver hard margins must not clip PDF'
    $small = [ElevenDocumentPrinter]::Fit(300, 400, $area)
    Assert ($small.Width -eq 300 -and $small.Height -eq 400) 'Small labels must not be enlarged to A4'
    $tooMany = Join-Path $root 'too-many.pdf'; New-DocumentFixture $tooMany 31
    $rejected = $false
    try { Convert-DocumentPdf $tooMany (Join-Path $root 'oversize') | Out-Null } catch { $rejected = $true }
    Assert $rejected 'PDF over 30 pages must be rejected before any print'
    $bad = Join-Path $root 'bad.pdf'; [IO.File]::WriteAllText($bad, '%PDF-invalid')
    $rejected = $false
    try { Convert-DocumentPdf $bad (Join-Path $root 'invalid') | Out-Null } catch { $rejected = $true }
    Assert $rejected 'Invalid PDF must fail before printing'

    $journal = Join-Path $root 'job.json'
    $record = @{id=[Guid]::NewGuid().ToString();status='started';acked=$false}
    Save-Journal $journal $record
    Invoke-Renderer $record $journal (Join-Path $PSHOME 'powershell.exe') '-NoProfile -NonInteractive -Command "exit 20"' 15000 20
    Assert ($record.status -eq 'failed' -and $record.diagnostic.code -eq 'document_render_failed' -and $record.renderer_exited) 'Native preparation failure is known not sent'
    $record = @{id=[Guid]::NewGuid().ToString();status='started';acked=$false}
    Invoke-Renderer $record $journal (Join-Path $PSHOME 'powershell.exe') '-NoProfile -NonInteractive -Command "exit 21"' 15000 20
    Assert ($record.status -eq 'uncertain' -and $record.renderer_exited) 'Driver interruption cannot automatically repeat'

    $sha = (Get-FileHash $pdf -Algorithm SHA256).Hash.ToLowerInvariant()
    $script:dispatches = 0
    $dispatch = { param($entry,$path,$document); $script:dispatches++; Set-PrintOutcome $entry 'submitted' 'document_accepted' }
    $copy = Join-Path $root 'copy.pdf'
    $fixturePdf = $pdf
    $download = { param($target); Copy-Item -LiteralPath $fixturePdf -Destination $target }.GetNewClosure()
    $record = @{id=[Guid]::NewGuid().ToString();status='preparing';sha256=$sha;acked=$false}
    Save-Journal $journal $record
    $paused = $false
    try { Invoke-PreparedPrint $record $journal $copy { throw 'temporary connection failure' } {} $dispatch {} $true } catch { $paused = $true }
    Assert ($paused -and $record.status -eq 'preparing' -and $script:dispatches -eq 0) 'Transient download must retain same pending job'
    $paused = $false
    try { Invoke-PreparedPrint $record $journal $copy $download { throw 'spooler stopped' } $dispatch {} $true } catch { $paused = $true }
    Assert ($paused -and $record.status -eq 'preparing' -and $script:dispatches -eq 0) 'Stopped spooler must not discard pending document'
    Invoke-PreparedPrint $record $journal $copy $download {} $dispatch {} $true
    Invoke-PreparedPrint $record $journal $copy $download {} $dispatch {} $true
    Assert ($record.status -eq 'submitted' -and $script:dispatches -eq 1) 'Recovery must dispatch exactly once'

    $record = @{id=[Guid]::NewGuid().ToString();status='preparing';sha256=$sha;acked=$false}
    $denied = {
        $deniedException = New-Object Exception 'request denied'
        Add-Member -InputObject $deniedException -NotePropertyName Response -NotePropertyValue ([pscustomobject]@{StatusCode=403})
        throw $deniedException
    }
    Invoke-PreparedPrint $record $journal $copy $denied {} $dispatch {} $true
    Assert ($record.status -eq 'failed' -and $script:dispatches -eq 1) 'Revoked request must release queue without dispatch'
    Write-Host 'PASS: native multi-page PDF rasterization, bounds, order, safe failure and durable recovery. No print dispatched.'
} finally {
    [GC]::Collect(); [GC]::WaitForPendingFinalizers()
    Remove-Item -LiteralPath $root -Recurse -Force
}
