# Copyright 2027 ScholarQuorum Contributors
# SPDX-License-Identifier: Apache-2.0
#
# Starts a full local ScholarQuorum stack for development and demo recording:
#   - 4-node scholarquorum-core CometBFT v0.40.1 testnet (127.0.0.1:8081..8084)
#   - Private Python/Astropy 8.0.3 worker (127.0.0.1:8100, auth=none localhost-only)
#   - Primary & Mirror content-addressed artifact stores (127.0.0.1:8101, 8102)
#   - ScholarQuorum Lab Express + Vite server (http://localhost:3000)
#
# Usage:
#   $env:GEMINI_API_KEY = "..."   # Optional; omit for honest degraded/fixture mode
#   .\deploy\local-fullstack.ps1 -CoreDir ..\scholarquorum-core

param(
  [string]$CoreDir = "..\scholarquorum-core",
  [string]$WorkDir = "$env:LOCALAPPDATA\ScholarQuorum\local-stack",
  [string]$ChainId = "sq-local-01",
  [int]$LabPort = 3000,
  [string]$TokenFile = ""
)

$ErrorActionPreference = "Stop"
if (-not $env:GEMINI_API_KEY -and $TokenFile) {
  if (-not (Test-Path $TokenFile)) { throw "TokenFile not found: $TokenFile" }
  $env:GEMINI_API_KEY = (Get-Content -Raw -Path $TokenFile).Trim()
}
$labRoot = Resolve-Path (Join-Path $PSScriptRoot "..")
$sqd = Join-Path (Resolve-Path $CoreDir) "bin\sqd.exe"
$py = Join-Path $labRoot "worker\.venv\Scripts\python.exe"
$workerDir = Join-Path $labRoot "worker"

if (-not (Test-Path $sqd)) { throw "Build scholarquorum-core first: go build -o bin/sqd.exe ./cmd/sqd" }
if (-not (Test-Path $py)) { throw "Run 'uv sync --frozen' inside $workerDir first" }

New-Item -ItemType Directory -Force -Path "$WorkDir\testnet", "$WorkDir\primary", "$WorkDir\mirror", "$WorkDir\lab-data" | Out-Null
if (-not (Test-Path "$WorkDir\testnet\node1\config\genesis.json")) {
  & $sqd testnet --dir "$WorkDir\testnet" --chain-id $ChainId --nodes 4 --base-port 26600 | Out-Null
}

$genPath = "$WorkDir\testnet\node1\config\genesis.json"
$domain = (Get-Content -Raw $genPath | ConvertFrom-Json).app_state.domain
$env:GEN_PATH = $genPath
$tsxBin = Join-Path $labRoot "node_modules\.bin\tsx.cmd"
Push-Location $labRoot
$genesisSha = (& $tsxBin -e "import fs from 'node:fs'; import { canonicalizeJCS, sha256Hex } from './server/jcs.ts'; const g = JSON.parse(fs.readFileSync(process.env.GEN_PATH!, 'utf8')); console.log(sha256Hex(Buffer.from(canonicalizeJCS(g), 'utf8')));")
Pop-Location
$genesisSha = "$genesisSha".Trim()

$procs = @()
try {
  for ($i = 1; $i -le 4; $i++) {
    $apiPort = 8080 + $i
    $mcpPort = 8090 + $i
    $procs += Start-Process -FilePath $sqd -ArgumentList @("start","--home","$WorkDir\testnet\node$i","--api-addr","127.0.0.1:$apiPort","--mcp-addr","127.0.0.1:$mcpPort") -PassThru -WindowStyle Hidden
  }
  $env:WORKER_AUTH_MODE = "none"
  $defaultFitsDir = Join-Path $workerDir "data"
  $fallbackFitsDir = Join-Path (Split-Path $labRoot -Parent) "scholarquorum-worker\data"
  if (Test-Path (Join-Path $defaultFitsDir "kplr011904151-2009350155506_llc.fits")) {
    $env:FITS_CACHE_DIR = $defaultFitsDir
  } elseif (Test-Path (Join-Path $fallbackFitsDir "kplr011904151-2009350155506_llc.fits")) {
    $env:FITS_CACHE_DIR = $fallbackFitsDir
  } else {
    $env:FITS_CACHE_DIR = $defaultFitsDir
  }
  $procs += Start-Process -FilePath $py -WorkingDirectory $workerDir -ArgumentList @("-m","uvicorn","worker.server:app","--host","127.0.0.1","--port","8100") -PassThru -WindowStyle Hidden
  $env:ARTIFACT_STORE_DIR = "$WorkDir\primary"
  $procs += Start-Process -FilePath $py -WorkingDirectory $workerDir -ArgumentList @("-m","uvicorn","worker.artifact_server:app","--host","127.0.0.1","--port","8101") -PassThru -WindowStyle Hidden
  $env:ARTIFACT_STORE_DIR = "$WorkDir\mirror"
  $procs += Start-Process -FilePath $py -WorkingDirectory $workerDir -ArgumentList @("-m","uvicorn","worker.artifact_server:app","--host","127.0.0.1","--port","8102") -PassThru -WindowStyle Hidden

  $env:PORT = "$LabPort"
  $env:HOSTED_DEMO = "false"
  $env:WORKER_AUTH_MODE = "none"
  $env:CORE_BASE_URL = "http://127.0.0.1:8081"
  $env:CORE_CHAIN_ID = $ChainId
  $env:CORE_GENESIS_SHA256 = $genesisSha
  $env:CORE_DOMAIN = $domain
  $env:WORKER_BASE_URL = "http://127.0.0.1:8100"
  $env:REPLAY_WORKER_URL = "http://127.0.0.1:8100"
  $env:ARTIFACT_PRIMARY_URL = "http://127.0.0.1:8101"
  $env:ARTIFACT_MIRROR_URL = "http://127.0.0.1:8102"
  $env:DATA_DIR = "$WorkDir\lab-data"

  Write-Host "ScholarQuorum full local stack starting:"
  Write-Host "  Lab:      http://localhost:$LabPort"
  Write-Host "  Core:     http://127.0.0.1:8081..8084 (chain_id=$ChainId, genesis=$($genesisSha.Substring(0,12))...)"
  Write-Host "  Worker:   http://127.0.0.1:8100"
  Write-Host "  Stores:   http://127.0.0.1:8101 (primary), http://127.0.0.1:8102 (mirror)"
  Write-Host "  Gemini:   $(if ($env:GEMINI_API_KEY) { 'configured server-side' } else { 'NOT SET (degraded/fixture mode)' })"
  Write-Host "Press Ctrl+C to stop all services."

  Set-Location $labRoot
  & $tsxBin server.ts
} finally {
  foreach ($p in $procs) {
    if ($null -ne $p -and -not $p.HasExited) {
      try { taskkill /PID $p.Id /T /F | Out-Null } catch {}
    }
  }
}
