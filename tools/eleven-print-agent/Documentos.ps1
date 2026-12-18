# Native PDF -> raster -> installed Windows driver. Dot-sourcing never prints.
param([string]$Pdf, [string]$Printer, [string]$JobId, [string]$InspectQueue, [string]$ResumeConfirmation, [switch]$Recovery,
      [string]$ProgressPath, [ValidateSet(200,300)][int]$RasterDpi = 300)
$ErrorActionPreference = 'Stop'

# System.Printing.PrintQueueStatus / PrintJobStatus flags. Numeric masks let
# tests cover combined flags without opening or modifying an actual printer.
function Get-DocumentQueueResult([int]$queueFlags, [int[]]$jobFlags) {
    if ($queueFlags -band 1) { return 44 } # Paused
    if ($queueFlags -band 128) { return 42 } # Offline
    if ($queueFlags -band (8 + 16 + 32 + 64 + 2048 + 4194304)) { return 43 } # media, tray or door
    if ($queueFlags -band (2 + 4 + 4096 + 262144 + 524288 + 1048576 + 2097152 + 8388608)) { return 45 }
    $pending = $false
    foreach ($state in $jobFlags) {
        if ($state -band (128 + 256 + 4096)) { continue } # printed, deleted, completed
        if ($state -band 1) { return 50 }
        if ($state -band 32) { return 42 }
        if ($state -band 64) { return 43 }
        if ($state -band (2 + 512 + 1024)) { return 45 }
        if (($state -band 8192) -and -not ($state -band (4 + 8 + 16 + 2048))) { continue } # retained after print
        # Even status 0 can be a waiting document. Do not pile up new jobs.
        $pending = $true
    }
    if ($pending) { return 41 }
    return 40
}

function Get-ConfiguredDocumentPrinter {
    $settings = Get-Content -LiteralPath (Join-Path $env:LOCALAPPDATA 'ElevenPrint\config.json') -Raw | ConvertFrom-Json
    if (($settings.profile -and $settings.profile -ne 'documents') -or -not $settings.printer) { throw 'Configuracao A4 ausente.' }
    return [string]$settings.printer
}

function Test-HpDocumentName([string]$name) {
    # Limit manual actions to local HP names. No switches, UNC paths, quotes,
    # metacharacters or label devices in the PrintUI command line.
    return ($name -match '\A(?:HP\b|Hewlett[- ]Packard\b)[\p{L}\p{N} ()_.-]*\z' -and $name -notmatch 'Zebra|ZDesigner|ZD220|ZPL|Etiqueta')
}

function Resume-ConfirmedHpQueue($queue, [string]$configured, [string]$confirmation) {
    if ($confirmation -cne 'RETOMAR' -or -not (Test-HpDocumentName $configured)) { return 47 }
    $queue.Refresh()
    if ($queue.get_Name() -ne $configured -or -not (Test-HpDocumentName $queue.get_QueueDriver().get_Name())) { return 47 }
    $flags = [int]$queue.get_QueueStatus()
    if (-not ($flags -band 1) -or (Get-DocumentQueueResult ($flags -band (-bnot 1)) @()) -ne 40) { return 47 }
    # Only a paused queue, never the service or an individual job.
    $queue.Resume()
    $queue.Refresh()
    if ($queue.get_QueueStatus() -band 1) { return 47 }
    return 51
}

function Read-DocumentQueue([string]$name, [string]$confirmation) {
    if ($name -match 'Zebra|ZDesigner|ZD220|\bZPL\b') { return 49 }
    if ($confirmation -and ($confirmation -cne 'RETOMAR' -or -not (Test-HpDocumentName $name) -or $name -ne (Get-ConfiguredDocumentPrinter))) { return 47 }
    if ((Get-Service -Name Spooler -ErrorAction Stop).Status -ne 'Running') { return 46 }
    Add-Type -AssemblyName System.Printing
    $server = New-Object System.Printing.LocalPrintServer
    $queue = $null
    try {
        if ($confirmation) {
            # Uses only existing permissions. No elevation and no fallback.
            $queue = [System.Printing.PrintQueue]::new($server, $name, [System.Printing.PrintSystemDesiredAccess]::AdministratePrinter)
            return Resume-ConfirmedHpQueue $queue $name $confirmation
        }
        # Resolve the one destination directly without enumerating other devices.
        $queue = $server.GetPrintQueue($name)
        if ($queue.get_QueueDriver().get_Name() -match 'Zebra|ZDesigner|ZD220|\bZPL\b') { return 49 }
        $watch = [Diagnostics.Stopwatch]::StartNew()
        do {
            $queue.Refresh()
            $flags = $queue.get_QueueStatus()
            $jobs = $queue.GetPrintJobInfoCollection()
            try {
                $states = @(foreach ($job in $jobs) { [int]$job.get_JobStatus() })
                $result = Get-DocumentQueueResult ([int]$flags) $states
            } finally { if ($jobs -is [IDisposable]) { $jobs.Dispose() } }
            # A healthy queue often drains within a few seconds. Wait inside
            # the helper to avoid launching a PowerShell process per poll.
            if ($result -ne 41 -or $watch.ElapsedMilliseconds -ge 7000) { return $result }
            Start-Sleep -Milliseconds 700
        } while ($true)
    } catch {
        $cause = $_.Exception.GetBaseException()
        if (($cause.HResult -band 65535) -eq 1801) { return 49 } # ERROR_INVALID_PRINTER_NAME
        return 47
    } finally {
        if ($queue) { $queue.Dispose() }
        $server.Dispose()
    }
}

function Show-DocumentQueueRecovery {
    . (Join-Path $PSScriptRoot 'Impressao.ps1')
    $name = Get-ConfiguredDocumentPrinter
    if (-not (Test-HpDocumentName $name)) { throw 'O diagnostico local exige uma HP configurada para A4.' }
    Write-Host "Eleven Diagnostico A4 | $name | agente $script:AgentVersion"
    do {
        $condition = Get-DocumentQueueCondition (Invoke-DocumentQueueProbe $name)
        Write-Host "[$($condition.code)] $($condition.hint)"
        Write-Host 'Confira papel, cabo e a fila da HP. Nao repita uma impressao incerta.'
        Write-Host 'Para um documento parado, confira o trabalho na janela da HP antes de agir sobre ele.'
        $prompt = 'F = abrir fila da HP | V = verificar de novo | Enter = sair'
        if ($condition.code -eq 'queue_paused') { $prompt += ' | R = retomar fila da HP' }
        $choice = Read-Host $prompt
        if ($choice -eq 'F') {
            # PrintUI /o opens only this queue. Individual job decisions stay
            # in the native Windows dialog where the job can be identified.
            $system = [Environment]::SystemDirectory
            Start-Process -FilePath (Join-Path $system 'rundll32.exe') -WorkingDirectory $system -ArgumentList ('printui.dll,PrintUIEntry /o /n "' + $name + '"')
        } elseif ($choice -eq 'R' -and $condition.code -eq 'queue_paused') {
            Write-Host "Documentos pendentes em $name podem sair ao retomar. Confira a fila e o papel."
            $answer = Read-Host 'Digite RETOMAR para liberar somente essa fila da HP ou Enter para cancelar'
            if ($answer -cne 'RETOMAR') { Write-Host 'Acao cancelada.' }
            elseif ((Invoke-DocumentQueueProbe $name -resumeConfirmation $answer) -eq 51) { Write-Host 'Fila da HP retomada. Confira a saida do papel.' }
            else { Write-Host 'Retomada nao confirmada. Confira a fila e suas permissoes no Windows.' }
        }
    } while ($choice -in @('V', 'F', 'R'))
}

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

function Set-DocumentProgress([string]$marker, [string]$stage) {
    if ($marker) { [IO.File]::WriteAllText($marker, $stage) }
}

function Convert-DocumentPdf([string]$Path, [string]$Directory, [int]$dpi = 300, [string]$marker = '') {
    Set-DocumentProgress $marker 'pdf'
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
        Set-DocumentProgress $marker ("pagina-" + ($i + 1))
        $page = $document.GetPage($i)
        $stream = [Windows.Storage.Streams.InMemoryRandomAccessStream, Windows.Storage.Streams, ContentType=WindowsRuntime]::new()
        try {
            $w = [double]$page.Size.Width; $h = [double]$page.Size.Height
            if ($w -le 0 -or $h -le 0 -or [double]::IsInfinity($w + $h) -or [double]::IsNaN($w + $h)) { throw 'Pagina invalida.' }
            # Up to 300 dpi, bounded to one A4-sized raster. Oversized PDF pages shrink,
            # never allocate unbounded bitmaps. Pages are decoded one at a time.
            $scale = [Math]::Min([double]$dpi / 96.0, [Math]::Ceiling(3508.0 * $dpi / 300.0) / [Math]::Max($w, $h))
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
    if ($InspectQueue) {
        try {
            $name = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($InspectQueue))
            exit (Read-DocumentQueue $name $ResumeConfirmation)
        } catch { exit 47 }
    }
    if ($Recovery) {
        try { Show-DocumentQueueRecovery }
        catch { Read-Host 'Diagnostico indisponivel. Confira a instalacao do Eleven Impressao. Enter para sair' }
        return
    }
    if (-not $Pdf -or -not $Printer -or -not $JobId -or -not $ProgressPath) { exit 20 }
    $directory = "$Pdf.render"
    $printing = $false; $printDocument = $null
    try {
        [void][Guid]::Parse($JobId)
        # Finish every page before starting the only spooler job. A corrupt final
        # page cannot result in an unnoticed partial document.
        New-Item -ItemType Directory -Path $directory -Force | Out-Null
        $pages = Convert-DocumentPdf $Pdf $directory $RasterDpi $ProgressPath
        Set-DocumentProgress $ProgressPath 'driver'
        $printDocument = [ElevenDocumentPrinter]::Create($Printer, $JobId, $pages)
        # Same-directory rename is the dispatch boundary. Never recreate the
        # preparation marker after this point, even on an exception in Print().
        [IO.File]::Move($ProgressPath, "$ProgressPath.sending")
        $printing = $true
        $printDocument.Print()
        [IO.File]::Move("$ProgressPath.sending", "$ProgressPath.accepted")
        exit 0 # Spooler acceptance, not proof of physical paper output.
    } catch {
        # Fixed exit codes contain no document data, paths or credentials.
        if ($printing) { exit 21 } else { exit 20 }
    } finally {
        if ($printDocument) { $printDocument.Dispose() }
        # The agent removes rasters and markers after confirmed process exit.
    }
}
