# download-llama-cpp.ps1
# Download llama.cpp native Windows binary and GGUF AI model for 100% independent execution (No Ollama needed!)

$ErrorActionPreference = "Stop"

$RootDir = "C:\Users\Alisha\Downloads\zero-agentc\zero-agentc"
$BinDir = "$RootDir\bin\llama-cpp"
$ModelDir = "$RootDir\models\gguf"

$LlamaServerExe = "$BinDir\llama-server.exe"
$ModelFile = "$ModelDir\qwen2.5-3b-instruct-q4_k_m.gguf"

$LlamaReleaseUrl = "https://github.com/ggerganov/llama.cpp/releases/download/b3560/llama-b3560-bin-win-avx2-x64.zip"
$ModelDownloadUrl = "https://huggingface.co/Qwen/Qwen2.5-3B-Instruct-GGUF/resolve/main/qwen2.5-3b-instruct-q4_k_m.gguf"

Write-Host "============================================================" -ForegroundColor Cyan
Write-Host "  Zero Assistant - Standalone llama.cpp Model Downloader  " -ForegroundColor Cyan
Write-Host "============================================================" -ForegroundColor Cyan
Write-Host ""

# 1. Create target directories
if (!(Test-Path -Path $BinDir)) { New-Item -ItemType Directory -Path $BinDir | Out-Null }
if (!(Test-Path -Path $ModelDir)) { New-Item -ItemType Directory -Path $ModelDir | Out-Null }

# 2. Download llama-server binary if missing
if (-not (Test-Path $LlamaServerExe)) {
    Write-Host "[1/2] Downloading standalone llama.cpp server for Windows..." -ForegroundColor Yellow
    $zipPath = "$BinDir\llama-cpp.zip"
    Invoke-WebRequest -Uri $LlamaReleaseUrl -OutFile $zipPath
    Write-Host "  Extracting llama-server.exe..." -ForegroundColor DarkGray
    Expand-Archive -Path $zipPath -DestinationPath $BinDir -Force
    Remove-Item $zipPath -Force
    Write-Host "  [OK] llama.cpp engine ready!" -ForegroundColor Green
} else {
    Write-Host "[1/2] Found existing llama.cpp engine at $LlamaServerExe" -ForegroundColor Green
}

# 3. Download GGUF Model using curl.exe with auto-resume support
if ((-not (Test-Path $ModelFile)) -or ((Get-Item $ModelFile).Length -lt 1900000000)) {
    Write-Host "[2/2] Downloading Qwen2.5-3B-Instruct GGUF AI model (~1.98 GB) using curl..." -ForegroundColor Yellow
    Write-Host "  Destination: $ModelFile" -ForegroundColor DarkGray
    curl.exe -L -C - --output "$ModelFile" "$ModelDownloadUrl"
    Write-Host "  [OK] GGUF AI Model downloaded successfully!" -ForegroundColor Green
} else {
    Write-Host "[2/2] Found complete GGUF model at $ModelFile" -ForegroundColor Green
}

Write-Host ""
Write-Host "============================================================" -ForegroundColor Green
Write-Host "  Independent llama.cpp setup ready! Zero runs 100% offline " -ForegroundColor Green
Write-Host "  without needing Ollama installed.                         " -ForegroundColor Green
Write-Host "============================================================" -ForegroundColor Green
