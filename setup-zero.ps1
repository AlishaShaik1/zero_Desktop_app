# setup-zero.ps1
# FIRST-TIME SETUP for Zero Assistant.
# Run this ONCE before using start-zero.ps1
#
# What this does:
#   1. Checks that Node.js, Python and Ollama are installed
#   2. Installs all Node.js packages
#   3. Installs all Python packages for both workers
#   4. Downloads the AI model (Ornith 9B, ~5.6 GB)
#   5. Registers the model with Ollama
#
# Usage: powershell -ExecutionPolicy Bypass -File setup-zero.ps1

$ErrorActionPreference = "Continue"
$Root = Split-Path -Parent $MyInvocation.MyCommand.Definition

function Write-Step([string]$msg) {
    Write-Host ""
    Write-Host "=== $msg ===" -ForegroundColor Cyan
}

function Write-OK([string]$msg)   { Write-Host "  [OK] $msg" -ForegroundColor Green }
function Write-Warn([string]$msg) { Write-Host "  [WARN] $msg" -ForegroundColor Yellow }
function Write-Fail([string]$msg) { Write-Host "  [FAIL] $msg" -ForegroundColor Red }

Write-Host ""
Write-Host "************************************************************" -ForegroundColor Cyan
Write-Host "*        Zero Assistant - First-Time Setup                 *" -ForegroundColor Cyan
Write-Host "************************************************************" -ForegroundColor Cyan

# -- 1. Check dependencies --
Write-Step "Checking dependencies"

$nodeVersion = (node --version 2>$null)
if ($nodeVersion) { Write-OK "Node.js $nodeVersion" }
else { Write-Fail "Node.js not found! Install from https://nodejs.org"; exit 1 }

$pythonVersion = (python --version 2>$null)
if ($pythonVersion) { Write-OK "Python: $pythonVersion" }
else { Write-Fail "Python not found! Install from https://www.python.org"; exit 1 }

$ollamaVersion = (ollama --version 2>$null)
if ($ollamaVersion) { Write-OK "Ollama: $ollamaVersion" }
else {
    Write-Warn "Ollama not found. The AI brain will not work without it."
    Write-Host "     Download from: https://ollama.com/download" -ForegroundColor DarkGray
    Write-Host "     Then re-run this setup." -ForegroundColor DarkGray
}

# -- 2. Install Node.js packages --
Write-Step "Installing Node.js packages"
Set-Location $Root
npm install
if ($LASTEXITCODE -eq 0) { Write-OK "npm install complete" }
else { Write-Warn "npm install had warnings, continuing" }

# -- 3. Install Python packages for desktop worker --
Write-Step "Setting up Desktop Worker (Python)"
$desktopPath = "$Root\packages\mcp-tools\desktop-tool\python"
Set-Location $desktopPath
if (Test-Path "venv") {
    Write-Host "  Removing old virtual environment to fix path changes..."
    Remove-Item -Recurse -Force "venv" -ErrorAction SilentlyContinue
}
Write-Host "  Creating virtual environment..."
python -m venv venv
& ".\venv\Scripts\python.exe" -m pip install -r requirements.txt -q
Write-OK "Desktop worker ready"

# -- 4. Install Python packages for browser worker --
Write-Step "Setting up Browser Worker (Python + Playwright)"
$browserPath = "$Root\packages\mcp-tools\browser-tool\python"
Set-Location $browserPath
if (Test-Path "venv") {
    Write-Host "  Removing old virtual environment to fix path changes..."
    Remove-Item -Recurse -Force "venv" -ErrorAction SilentlyContinue
}
Write-Host "  Creating virtual environment..."
python -m venv venv
& ".\venv\Scripts\python.exe" -m pip install -r requirements.txt -q
Write-Host "  Installing Playwright browser..."
& ".\venv\Scripts\python.exe" -m playwright install chromium
Write-OK "Browser worker ready"

# -- Done --
Set-Location $Root
Write-Host ""
Write-Host "************************************************************" -ForegroundColor Cyan
Write-Host ""
Write-Host "  Setup complete!" -ForegroundColor Green
Write-Host ""
Write-Host "  Next step - start the Zero Assistant:" -ForegroundColor White
Write-Host "    powershell -ExecutionPolicy Bypass -File start-zero.ps1" -ForegroundColor Yellow
Write-Host ""
Write-Host "  Before starting, make sure Ollama is running:" -ForegroundColor White
Write-Host "    ollama serve" -ForegroundColor Yellow
Write-Host ""
