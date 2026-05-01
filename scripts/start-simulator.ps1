$ErrorActionPreference = 'Stop'

$RootPath = Split-Path -Parent $PSScriptRoot
$NodeModulesPath = Join-Path $RootPath 'node_modules'
$RuntimeRoot = Join-Path $RootPath '.runtime'
$MinimumFallbackNodeVersion = 'v22.13.0'

function Test-CommandAvailable {
  param([Parameter(Mandatory = $true)][string]$Name)
  return [bool](Get-Command $Name -ErrorAction SilentlyContinue)
}

function Get-CommandPath {
  param([Parameter(Mandatory = $true)][string]$Name)
  $command = Get-Command $Name -ErrorAction SilentlyContinue
  if ($command) { return $command.Source }
  return $null
}

function Test-NodeVersionSupported {
  param([Parameter(Mandatory = $true)][string]$NodePath)

  try {
    $versionText = & $NodePath --version
    if ($versionText -notmatch '^v?(\d+)\.(\d+)\.(\d+)') { return $false }
    $major = [int]$Matches[1]
    $minor = [int]$Matches[2]

    if ($major -eq 20 -and $minor -ge 19) { return $true }
    if ($major -eq 22 -and $minor -ge 12) { return $true }
    if ($major -gt 22) { return $true }
    return $false
  } catch {
    return $false
  }
}

function Get-PortableNodePlatform {
  switch ($env:PROCESSOR_ARCHITECTURE) {
    'ARM64' { return 'win-arm64' }
    'AMD64' { return 'win-x64' }
    default { return 'win-x64' }
  }
}

function Get-PreferredNodeVersion {
  try {
    [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
    $releases = Invoke-RestMethod -Uri 'https://nodejs.org/dist/index.json'
    $release = $releases | Where-Object {
      $_.lts -and $_.version -match '^v?(\d+)\.' -and [int]$Matches[1] -ge 20
    } | Select-Object -First 1

    if ($release) { return $release.version }
  } catch {
    Write-Host 'Could not read the latest Node.js release list; using a known compatible LTS version.' -ForegroundColor Yellow
  }

  return $MinimumFallbackNodeVersion
}

function Install-PortableNode {
  if (-not (Test-Path $RuntimeRoot)) {
    New-Item -ItemType Directory -Path $RuntimeRoot | Out-Null
  }

  $platform = Get-PortableNodePlatform
  $nodeVersion = Get-PreferredNodeVersion
  $nodeFolderName = "node-$nodeVersion-$platform"
  $nodeInstallPath = Join-Path $RuntimeRoot $nodeFolderName
  $nodeExePath = Join-Path $nodeInstallPath 'node.exe'

  if (-not (Test-Path $nodeExePath)) {
    $archivePath = Join-Path $RuntimeRoot "$nodeFolderName.zip"
    $downloadUrl = "https://nodejs.org/dist/$nodeVersion/$nodeFolderName.zip"

    Write-Host "Node.js was not found or is too old. Downloading portable Node.js $nodeVersion..." -ForegroundColor Yellow
    Write-Host "Source: $downloadUrl" -ForegroundColor DarkGray
    [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
    Invoke-WebRequest -Uri $downloadUrl -OutFile $archivePath -UseBasicParsing

    Write-Host 'Extracting portable Node.js runtime...' -ForegroundColor Yellow
    Expand-Archive -Path $archivePath -DestinationPath $RuntimeRoot -Force
    Remove-Item $archivePath -Force
  } else {
    Write-Host "Using portable Node.js runtime from $nodeInstallPath" -ForegroundColor DarkGray
  }

  $env:PATH = "$nodeInstallPath;$env:PATH"
}

function Ensure-NodeRuntime {
  $nodePath = Get-CommandPath 'node'
  $npmPath = Get-CommandPath 'npm'

  if ($nodePath -and $npmPath -and (Test-NodeVersionSupported $nodePath)) {
    Write-Host "Using Node.js $(& $nodePath --version)" -ForegroundColor DarkGray
    return
  }

  if ($nodePath -and -not (Test-NodeVersionSupported $nodePath)) {
    Write-Host "Installed Node.js $(& $nodePath --version) is too old for this project." -ForegroundColor Yellow
  }

  Install-PortableNode

  $nodePath = Get-CommandPath 'node'
  $npmPath = Get-CommandPath 'npm'

  if (-not $nodePath -or -not $npmPath -or -not (Test-NodeVersionSupported $nodePath)) {
    throw 'Could not prepare a compatible Node.js runtime. Check your internet connection or install Node.js LTS manually.'
  }

  Write-Host "Using Node.js $(& $nodePath --version)" -ForegroundColor DarkGray
}

function Invoke-Npm {
  param([Parameter(ValueFromRemainingArguments = $true)][string[]]$Arguments)
  $npmPath = Get-CommandPath 'npm'
  if (-not $npmPath) { throw 'npm was not found after preparing Node.js.' }
  & $npmPath @Arguments
  return $LASTEXITCODE
}

try {
  Set-Location $RootPath
  $host.UI.RawUI.WindowTitle = 'Remote Sensing Satellite Simulator'

  Write-Host 'Remote Sensing Satellite Simulator' -ForegroundColor Cyan
  Write-Host '-----------------------------------'

  Ensure-NodeRuntime

  if (-not (Test-Path $NodeModulesPath)) {
    Write-Host 'Dependencies are missing. Running npm install first...' -ForegroundColor Yellow
    $installExitCode = Invoke-Npm install
    if ($installExitCode -ne 0) {
      throw "npm install failed with exit code $installExitCode."
    }
  }

  Write-Host 'Starting local development server. The browser should open automatically.' -ForegroundColor Green
  Write-Host 'Press Ctrl+C in this window to stop the simulator.' -ForegroundColor DarkGray
  $exitCode = Invoke-Npm start
} catch {
  $exitCode = 1
  Write-Host ''
  Write-Host $_.Exception.Message -ForegroundColor Red
}

Write-Host ''
Read-Host 'Press Enter to close this window'
exit $exitCode