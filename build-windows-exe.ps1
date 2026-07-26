# build-windows-exe.ps1
# Complete automated build pipeline for Windows

Write-Host "==========================================" -ForegroundColor Cyan
Write-Host "  Zero IDE: Compiling Final Windows .exe  " -ForegroundColor Cyan
Write-Host "==========================================" -ForegroundColor Cyan
Write-Host ""

Write-Host "[1/4] Ensuring build dependencies (jq)..." -ForegroundColor Yellow
if (-not (Test-Path "zero-ide\jq.exe")) {
    Invoke-WebRequest -Uri "https://github.com/jqlang/jq/releases/download/jq-1.7.1/jq-win64.exe" -OutFile "zero-ide\jq.exe"
}

# Add local folder to PATH so Bash can find jq.exe
$zeroIdePath = (Get-Item "zero-ide").FullName
$env:PATH = "$zeroIdePath;" + $env:PATH

cd zero-ide

Write-Host "[2/4] Setting build variables..." -ForegroundColor Yellow
$env:SHOULD_BUILD="yes"
$env:CI_BUILD="no"
$env:OS_NAME="windows"
$env:VSCODE_ARCH="x64"
$env:VSCODE_QUALITY="stable"

Write-Host "[3/4] Downloading core VSCodium repository..." -ForegroundColor Yellow
& "C:\Program Files\Git\bin\bash.exe" -c "./get_repo.sh"

if ($LASTEXITCODE -ne 0) {
    Write-Host "Error fetching repository!" -ForegroundColor Red
    exit $LASTEXITCODE
}

Write-Host "[4/4] Building Electron app (This will take 20-40 minutes)..." -ForegroundColor Yellow
& "C:\Program Files\Git\bin\bash.exe" -c "./build.sh"

if ($LASTEXITCODE -ne 0) {
    Write-Host "Build failed!" -ForegroundColor Red
    exit $LASTEXITCODE
}

Write-Host ""
Write-Host "==========================================" -ForegroundColor Green
Write-Host "  Success! Your .exe is ready.            " -ForegroundColor Green
Write-Host "==========================================" -ForegroundColor Green
