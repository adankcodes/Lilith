$ErrorActionPreference = 'Stop'
$searchDirectory = Join-Path $PSScriptRoot 'searxng'
$envFile = Join-Path $searchDirectory '.env'
$envExample = Join-Path $searchDirectory '.env.example'

if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
    throw 'Docker Desktop is not installed. Install and launch Docker Desktop, then run Start SearXNG.bat again.'
}

if (-not (Test-Path -LiteralPath $envFile)) {
    $secret = [guid]::NewGuid().ToString('N') + [guid]::NewGuid().ToString('N')
    $contents = Get-Content -LiteralPath $envExample -Raw
    $contents += "`r`nSEARXNG_SECRET=$secret`r`n"
    Set-Content -LiteralPath $envFile -Value $contents -Encoding ascii
}

docker info *> $null
if ($LASTEXITCODE -ne 0) {
    throw 'Docker Desktop is installed but its Linux engine is not running. Open Docker Desktop, wait until it says Engine running, then run Start SearXNG.bat again.'
}

Push-Location $searchDirectory
try {
    docker compose up -d
    if ($LASTEXITCODE -ne 0) { throw 'SearXNG failed to start. Run docker compose logs core from the searxng folder for details.' }
} finally {
    Pop-Location
}

Write-Host 'SearXNG is starting at http://127.0.0.1:8080'
