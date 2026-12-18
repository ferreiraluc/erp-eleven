$ErrorActionPreference = 'Stop'
$source = Split-Path $PSScriptRoot -Parent
. (Join-Path $source 'Documentos.ps1')
. (Join-Path $source 'Impressao.ps1')
function Assert($condition, $message) { if (-not $condition) { throw $message } }

# Pure status classification. Neither the service manager nor a printer is opened.
Assert ((Get-DocumentQueueResult 0 @()) -eq 40) 'Empty queue should be ready'
Assert ((Get-DocumentQueueResult 16777216 @(128, 256, 4096, 8192)) -eq 40) 'Sleeping printer and retained history must not block'
Assert ((Get-DocumentQueueResult 131072 @(128)) -eq 40) 'Low toner alone must not block printing'
foreach ($state in @(0, 4, 8, 16, 2048, (8192 + 16))) {
    Assert ((Get-DocumentQueueResult 0 @(128, $state)) -eq 41) 'Pending, spooling or deleting documents must drain first'
}
foreach ($case in @(
    @{ printer=129; job=0; expected=44 },
    @{ printer=130; job=0; expected=42 },
    @{ printer=18; job=0; expected=43 },
    @{ printer=262144; job=0; expected=45 },
    @{ printer=0; job=1; expected=50 },
    @{ printer=0; job=32; expected=42 },
    @{ printer=0; job=64; expected=43 },
    @{ printer=0; job=514; expected=45 }
)) {
    Assert ((Get-DocumentQueueResult $case.printer @(16,$case.job)) -eq $case.expected) 'Specific fault lost behind active job'
}

$record = @{id=[Guid]::NewGuid().ToString();status='preparing';acked=$false}
$initial = $record | ConvertTo-Json -Compress
foreach ($case in @(
    @{ result=41; code='queue_busy' },
    @{ result=42; code='queue_offline' },
    @{ result=43; code='queue_paper' },
    @{ result=44; code='queue_paused' },
    @{ result=45; code='queue_error' },
    @{ result=46; code='spooler_stopped' },
    @{ result=47; code='queue_check_failed' },
    @{ result=48; code='queue_timeout' },
    @{ result=49; code='queue_missing' }
    @{ result=50; code='document_paused' },
    @{ result=0; code='queue_check_failed' },
    @{ result=$null; code='queue_check_failed' }
)) {
    $diagnostic = $null
    try { Assert-DocumentQueueReady 'TEST-QUEUE' { $case.result } }
    catch { $diagnostic = Get-AgentPauseDiagnostic $_ $script:stage $record }
    Assert ($diagnostic.stage -eq 'queue_check' -and $diagnostic.code -eq $case.code) 'Unexpected queue failure diagnostic'
    Assert (($diagnostic | ConvertTo-Json -Compress) -notmatch 'TEST-QUEUE') 'Printer data leaked into agent diagnostic'
    Assert (($diagnostic.retry_seconds -eq 3) -eq ($case.result -eq 41)) 'Only a busy queue should poll quickly'
}
Assert-DocumentQueueReady 'TEST-QUEUE' { 40 }
Assert (($record | ConvertTo-Json -Compress) -eq $initial) 'Queue checks must not dispatch or mutate a journal'

$root = Join-Path ([IO.Path]::GetTempPath()) ('eleven-queue-test-' + [Guid]::NewGuid())
New-Item -ItemType Directory -Path $root | Out-Null
try {
    # No global service control, label locks or destructive print actions.
    foreach ($file in @('Documentos.ps1', 'Impressao.ps1', 'Agente.ps1', 'Instalar.ps1')) {
        $body = Get-Content -LiteralPath (Join-Path $source $file) -Raw
        Assert ($body -notmatch '(?:Restart|Stop|Start|Suspend|Resume|Set)-Service|RunAs|Remove-PrintJob|Restart-PrintJob|\.Purge\(|\.Cancel\(') 'Service changes, escalation or job removal must not be available'
        if ($file -eq 'Documentos.ps1') {
            Assert ($body -notmatch 'ElevenPrintLabels|ElevenPrintTickets|agent\.lock|InstalledPrinters') 'HP diagnostics must be independent of other agents'
            Assert ($body -match 'PrintUIEntry /o /n ') 'Manual job review must open only the named HP queue'
        }
    }

    # Never contact a real printer. Confirm that only the exact configured HP
    # can be resumed, and only when paused, healthy and explicitly authorized.
    $name = 'HP Laser 103 107 108'
    & {
        function Get-Service { throw 'A disallowed destination must be rejected before looking up any service' }
        function Get-ConfiguredDocumentPrinter { return 'HP Laser 103 107 108' }
        Assert ((Read-DocumentQueue 'ZDesigner ZD220-203dpi ZPL') -eq 49) 'Label printer accepted by documents agent'
        Assert ((Read-DocumentQueue 'HP Another' 'RETOMAR') -eq 47) 'Unconfigured HP allowed'
    }
    $driver = [pscustomobject]@{ name=$name }
    Add-Member -InputObject $driver -MemberType ScriptMethod -Name get_Name -Value { return $this.name }
    $device = [pscustomobject]@{ name=$name; flags=1; resumes=0; driver=$driver }
    Add-Member -InputObject $device -MemberType ScriptMethod -Name Refresh -Value {}
    Add-Member -InputObject $device -MemberType ScriptMethod -Name get_Name -Value { return $this.name }
    Add-Member -InputObject $device -MemberType ScriptMethod -Name get_QueueDriver -Value { return $this.driver }
    Add-Member -InputObject $device -MemberType ScriptMethod -Name get_QueueStatus -Value { return $this.flags }
    Add-Member -InputObject $device -MemberType ScriptMethod -Name Resume -Value { $this.resumes++; $this.flags=0 }
    foreach ($unsafe in @('ZDesigner ZD220', 'HP Zebra', 'HP ZPL', 'HP Local /q', 'HP A4" /x', '\\pc\HP', 'HP Etiquetas')) {
        Assert (-not (Test-HpDocumentName $unsafe)) 'Unsafe or label queue accepted'
        Assert ((Resume-ConfirmedHpQueue $device $unsafe 'RETOMAR') -eq 47) 'Unexpected queue allowed'
    }
    foreach ($answer in @('', 'R', 'REINICIAR')) {
        Assert ((Resume-ConfirmedHpQueue $device $name $answer) -eq 47) 'Unexpected confirmation accepted'
    }
    $driver.name = 'ZDesigner ZD220-203dpi ZPL'
    Assert ((Resume-ConfirmedHpQueue $device $name 'RETOMAR') -eq 47) 'Renamed Zebra must be refused'
    $driver.name = $name
    Assert ((Resume-ConfirmedHpQueue $device 'HP Another' 'RETOMAR') -eq 47) 'Different HP destination accepted'
    foreach ($flags in @(0, 129, 17, 3)) {
        $device.flags = $flags
        Assert ((Resume-ConfirmedHpQueue $device $name 'RETOMAR') -eq 47) 'Unpaused or unhealthy HP resumed'
    }
    Assert ($device.resumes -eq 0) 'A rejected action touched the queue'
    $device.flags = 1
    Assert ((Resume-ConfirmedHpQueue $device $name 'RETOMAR') -eq 51) 'Confirmed and paused HP not resumed'
    Assert ($device.resumes -eq 1) 'Expected only one HP operation'

    # Exercise the agent handlers without a configuration, ERP or printer.
    & {
        param($sandbox)
        . (Join-Path $source 'Agente.ps1')
        $profile = 'documents'
        $config = @{ printer='TEST-QUEUE'; profile=$profile }
        $path = Join-Path $sandbox 'pending.json'
        $item = @{id=[Guid]::NewGuid().ToString();status='preparing';acked=$false}
        Save-Journal $path $item
        function Invoke-DocumentQueueProbe { return $probeCode }
        function Api { $script:acknowledgements++ }
        function Invoke-PreparedPrint { $script:preparations++ }
        $script:acknowledgements = 0
        $script:preparations = 0
        $script:lastQueueCheck = $null
        foreach ($probeCode in @(41, 48, 42)) {
            $blocked = $false
            try { Process-Job $item $path 'unused' } catch { $blocked = $script:stage -eq 'queue_check' }
            Assert ($blocked -and $script:preparations -eq 0 -and $script:acknowledgements -eq 0) 'Queue failure must not prepare or acknowledge'
            Assert ((Get-Content $path -Raw | ConvertFrom-Json).status -eq 'preparing') 'Queue failure discarded the durable claim'
        }
        $probeCode = 40
        Process-Job $item $path 'unused'
        Assert ($script:preparations -eq 1) 'A ready queue must permit the pending preparation'
        foreach ($outcome in @('submitted', 'uncertain')) {
            $item.status = $outcome
            $item.acked = $false
            $script:queueCheckPending = $false
            Acknowledge $path $item
            Assert ($script:queueCheckPending -and (Get-Content $path -Raw | ConvertFrom-Json).acked) 'Postflight must be scheduled after recording the result'
        }
        Assert ($script:acknowledgements -eq 2) 'One receipt per acknowledgement required'
    } $root

    # Test process outcomes without opening any printer. Only a stopped
    # preparation worker with a positive marker can be retried.
    & {
        $file = Join-Path $root 'unused.pdf'
        [IO.File]::WriteAllText($file, 'fixture')
        New-Item -ItemType Directory -Path "$file.render" | Out-Null
        function Invoke-Renderer($entry,$path,$program,$arguments,$timeout,$preExit,$marker) {
            $entry.calls++
            Assert ($entry.calls -le 2 -and $entry.status -eq 'started') 'Unexpected A4 attempt'
            $entry.renderer_exited = $case.stopped
            Set-PrintOutcome $entry 'uncertain' 'renderer_timeout' 45000
            if ($case.phase -eq 'missing') { return }
            Set-DocumentProgress $marker $case.phase
            if ($case.phase -in @('sending','accepted')) { [IO.File]::Move($marker,"$marker.$($case.phase)") }
            if ($entry.calls -eq 2) {
                Assert ($arguments -match '-STA' -and $entry.raster_dpi -eq 200) 'Fallback must use reduced raster'
                if ($case.recover) { Set-PrintOutcome $entry 'submitted' 'renderer_accepted' }
            }
        }
        foreach ($case in @(
            @{phase='pdf';stopped=$true;calls=2;status='failed'},
            @{phase='pagina-2';stopped=$true;calls=2;status='submitted';recover=$true},
            @{phase='driver';stopped=$true;calls=2;status='failed'},
            @{phase='driver';stopped=$false;calls=1;status='uncertain'},
            @{phase='sending';stopped=$true;calls=1;status='uncertain'},
            @{phase='accepted';stopped=$true;calls=1;status='submitted'},
            @{phase='missing';stopped=$true;calls=1;status='uncertain'},
            @{phase='invalid';stopped=$true;calls=1;status='uncertain'}
        )) {
            $entry = @{id=[Guid]::NewGuid();status='started';calls=0;sha256=(Get-FileHash $file).Hash}
            Invoke-A4Document $entry 'unused' 'unused' $file 'unused' 'unused'
            Assert ($entry.calls -eq $case.calls -and $entry.status -eq $case.status) "Unsafe recovery for $($case.phase)"
        }
    }
    # The same nested PowerShell invocation as the A4 agent, with an inert
    # helper instead of the PDF renderer. No device or document is touched.
    $program = if ($env:OS -eq 'Windows_NT') { 'powershell.exe' } else { 'pwsh' }
    $stub = Join-Path $root 'exit-test.ps1'
    $journal = Join-Path $root 'test.json'
    [IO.File]::WriteAllText($stub, @'
param([string]$Pdf, [string]$Printer, [Guid]$JobId)
if ($Printer -ne "Test's A4") { exit 22 }
exit ([int]$Pdf)
'@)
    foreach ($case in @(@{ exit=20; expected='failed' }, @{ exit=21; expected='uncertain' }, @{ exit=0; expected='submitted' })) {
        $entry = @{id=[Guid]::NewGuid().ToString();status='started';acked=$false}
        $encoded = Get-DocumentRendererCommand $stub $case.exit "Test's A4" $entry.id
        Invoke-Renderer $entry $journal (Join-Path $PSHOME $program) "-NoProfile -NonInteractive -ExecutionPolicy Bypass -EncodedCommand $encoded" 15000 20
        Assert ($entry.status -eq $case.expected -and $entry.diagnostic.exit_code -eq $case.exit) 'Nested PowerShell lost the renderer exit code'
        Assert (-not (Test-OwnedRendererRunning $entry)) 'Exited renderer must release future work'
        $script:unexpected = 0
        Invoke-PreparedPrint $entry $journal 'unused' { $script:unexpected++ } {} { $script:unexpected++ } {}
        Assert ($script:unexpected -eq 0) 'A terminal status was retried'
    }

    if ($env:OS -eq 'Windows_NT') {
        # Bind masks to the installed .NET Framework. Do not instantiate a print queue.
        Add-Type -AssemblyName System.Printing
        Assert ((Get-DocumentQueueResult ([int][System.Printing.PrintQueueStatus]::PaperJam) @()) -eq 43) 'Queue status mismatch'
        Assert ((Get-DocumentQueueResult 0 @([int][System.Printing.PrintJobStatus]::Blocked)) -eq 45) 'Job status mismatch'
        # Replace the *entire* probe entry point in a sandbox with an inert
        # helper. No network, printer, spooler or actual document is involved.
        Copy-Item -LiteralPath (Join-Path $source 'Impressao.ps1') -Destination $root
        $helper = Join-Path $root 'Documentos.ps1'
        [IO.File]::WriteAllText($helper, @'
param([string]$InspectQueue)
$name = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($InspectQueue))
if ($name -eq 'TEST & (A4)') { exit 40 }
Start-Sleep -Seconds 60
exit 41
'@)
        & {
            . (Join-Path $root 'Impressao.ps1')
            Assert ((Invoke-DocumentQueueProbe 'TEST & (A4)') -eq 40) 'Probe failed to preserve literal queue name and exit code'
            Assert ((Invoke-DocumentQueueProbe 'sleep' 300) -eq 48) 'A hanging probe must time out'
        }
    }
    Write-Host 'PASS: bounded A4 queue checks, device faults and recovery guards. No print or service operation.'
} finally { Remove-Item -LiteralPath $root -Recurse -Force }
