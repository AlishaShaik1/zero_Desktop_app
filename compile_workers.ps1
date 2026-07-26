# compile_workers.ps1
# This script compiles the python background workers into standalone .exe files using PyInstaller

$ErrorActionPreference = "Stop"

Write-Host "==========================================" -ForegroundColor Cyan
Write-Host "  Compiling ZERO IDE Python Workers       " -ForegroundColor Cyan
Write-Host "==========================================" -ForegroundColor Cyan
Write-Host ""

$workspace = (Get-Location).Path
$outDir = Join-Path $workspace "bin"

if (-not (Test-Path $outDir)) {
    New-Item -ItemType Directory -Force -Path $outDir | Out-Null
}

function Compile-Worker {
    param(
        [string]$WorkerName,
        [string]$WorkerPath,
        [string]$ScriptFile
    )

    Write-Host "Compiling $WorkerName..." -ForegroundColor Yellow
    Push-Location $WorkerPath

    if (-not (Test-Path "venv")) {
        Write-Host "Creating Virtual Environment..."
        python -m venv venv
    }

    # Use the venv python explicitly
    $venvPython = ".\venv\Scripts\python.exe"
    
    Write-Host "Installing dependencies + PyInstaller..."
    & $venvPython -m pip install -r requirements.txt
    & $venvPython -m pip install pyinstaller

    Write-Host "Running PyInstaller..."
    # Hide console window with --noconsole
    & $venvPython -m PyInstaller --onefile --noconsole $ScriptFile

    Write-Host "Copying executable to bin folder..."
    Copy-Item -Path "dist\$($ScriptFile.Replace('.py', '.exe'))" -Destination $outDir -Force

    Pop-Location
    Write-Host "[SUCCESS] $WorkerName compiled!`n" -ForegroundColor Green
}

# 1. Desktop Worker
Compile-Worker -WorkerName "Desktop Worker" -WorkerPath "packages\mcp-tools\desktop-tool\python" -ScriptFile "desktop_worker.py"

# 2. Browser Worker
Compile-Worker -WorkerName "Browser Worker" -WorkerPath "packages\mcp-tools\browser-tool\python" -ScriptFile "browser_worker.py"

Write-Host "==========================================" -ForegroundColor Cyan
Write-Host "  Compilation Complete! Binaries in \bin  " -ForegroundColor Cyan
Write-Host "==========================================" -ForegroundColor Cyan
