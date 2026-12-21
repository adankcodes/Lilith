$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$uiDirectory = Join-Path $projectRoot 'ui'
$electronEntry = Join-Path $uiDirectory 'electron.cjs'
$electronExecutable = Join-Path $uiDirectory 'node_modules\electron\dist\electron.exe'

$backendStatus = $null
try {
    $backendStatus = Invoke-RestMethod -Uri 'http://127.0.0.1:8000/' -TimeoutSec 1
} catch {
    # No Lilith service is responding; launch normally.
}

if ($backendStatus.name -eq 'Lilith' -and ([int]$backendStatus.memory_version -lt 24 -or [int]$backendStatus.desktop_version -lt 2)) {
    try {
        $electronProcesses = Get-CimInstance Win32_Process -Filter "Name = 'electron.exe'"
        foreach ($process in $electronProcesses) {
            if ($process.CommandLine -and $process.CommandLine.Contains($electronEntry)) {
                Stop-Process -Id $process.ProcessId -Force
            }
        }
    } catch {
        # The Electron startup check will report if it cannot replace the old backend.
    }
}

$dockerCommand = Get-Command docker -ErrorAction SilentlyContinue
if ($dockerCommand) {
    $ttsComposeFile = Join-Path $projectRoot 'tts\compose.yaml'
    & $dockerCommand.Source compose -f $ttsComposeFile up -d --build
    if ($LASTEXITCODE -ne 0) {
        Write-Warning "Kokoro voice service could not start. Lilith will open, but Bella's speech will be unavailable until Docker is running."
    }
} else {
    Write-Warning "Docker was not found. Lilith will open, but Bella's speech will be unavailable."
}

Start-Process -FilePath $electronExecutable -ArgumentList @($electronEntry) -WorkingDirectory $uiDirectory
