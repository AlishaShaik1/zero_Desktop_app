# start-zero.ps1
# One-click launcher for the Zero Assistant AI Agent system.
# Run this from: C:\Users\Alisha\Downloads\zero-agentc\zero-agentc\
#
# Usage: powershell -ExecutionPolicy Bypass -File start-zero.ps1

$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $MyInvocation.MyCommand.Definition
$ZeroProfile = "$env:USERPROFILE\.zero_browser_profile"

Write-Host ""
Write-Host "************************************************************" -ForegroundColor Cyan
Write-Host "*          Zero Assistant - Starting All Services          *" -ForegroundColor Cyan
Write-Host "************************************************************" -ForegroundColor Cyan
Write-Host ""

# ---------------------------------------------
# Check for AI Engine (llama.cpp with Ornith-9B)
# ---------------------------------------------
$LlamaServer = "$Root\bin\llama-cpp\llama-server.exe"
$OrnithModel = "$Root\models\gguf\ornith-9b-Q4_K_M.gguf"
$GgufModel   = "$Root\models\gguf\qwen2.5-3b-instruct-q4_k_m.gguf"

$ActiveModel = if (Test-Path $OrnithModel) { $OrnithModel } else { $GgufModel }

if ((Test-Path $LlamaServer) -and (Test-Path $ActiveModel)) {
    $modelName = [System.IO.Path]::GetFileName($ActiveModel)
    Write-Host "[AI Engine] Starting standalone llama.cpp server with Ornith-9B model ('$modelName') on port 8080 (No Ollama required!)..." -ForegroundColor Green
    Start-Process $LlamaServer -ArgumentList "--model `"$ActiveModel`" --port 8080 --ctx-size 8192" -WindowStyle Hidden
    Start-Sleep -Seconds 3
} else {
    # Fallback to Ollama if installed
    $ollamaPortOpen = Test-NetConnection -ComputerName 127.0.0.1 -Port 11434 -InformationLevel Quiet
    if (-not $ollamaPortOpen) {
        $ollamaExe = "$env:LOCALAPPDATA\Programs\Ollama\ollama.exe"
        if (Test-Path $ollamaExe) {
            Write-Host "[Ollama] Starting Ollama server in background..." -ForegroundColor Yellow
            Start-Process $ollamaExe -ArgumentList "serve" -WindowStyle Hidden
            Start-Sleep -Seconds 3
        } else {
            Write-Host "[AI Engine] Standalone llama.cpp or Ollama not found. Run 'powershell -File config/download-llama-cpp.ps1' to auto-download offline llama.cpp AI engine!" -ForegroundColor Yellow
        }
    } else {
        Write-Host "[Ollama] Ollama server is connected on port 11434 [OK]" -ForegroundColor Green
    }
}


# ---------------------------------------------
# 0. Launch browser using the user's REAL personal Edge profile (with all logins)
#    Zero closes any open Edge first, then relaunches with debug port so
#    all your saved logins (LeetCode, YouTube, Gmail, etc.) are available.
# ---------------------------------------------
$EdgeExe64  = "C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"
$EdgeExe    = "C:\Program Files\Microsoft\Edge\Application\msedge.exe"
$ChromeExe  = "C:\Program Files\Google\Chrome\Application\chrome.exe"

# Real profile paths (user's personal logins are here)
$RealEdgeData   = "$env:LOCALAPPDATA\Microsoft\Edge\User Data"
$RealChromeData = "$env:LOCALAPPDATA\Google\Chrome\User Data"

# Always kill ALL browser processes and relaunch Edge with the debug port.
# This is the ONLY way to guarantee a clean visible Edge window for Playwright.
Write-Host "[0/3] Closing all Edge/Chrome processes for a clean start..." -ForegroundColor Yellow
Stop-Process -Name msedge -Force -ErrorAction SilentlyContinue
Stop-Process -Name chrome -Force -ErrorAction SilentlyContinue
Start-Sleep -Seconds 3

# Now launch Edge with the CDP debug port and real personal profile
$EdgeExe64  = "C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"
$EdgeExe    = "C:\Program Files\Microsoft\Edge\Application\msedge.exe"
$ChromeExe  = "C:\Program Files\Google\Chrome\Application\chrome.exe"
$RealEdgeData   = "$env:LOCALAPPDATA\Microsoft\Edge\User Data"
$RealChromeData = "$env:LOCALAPPDATA\Google\Chrome\User Data"

if (Test-Path $EdgeExe64) {
    $BrowserExe  = $EdgeExe64
    $BrowserData = $RealEdgeData
    $BrowserName = "Edge"
} elseif (Test-Path $EdgeExe) {
    $BrowserExe  = $EdgeExe
    $BrowserData = $RealEdgeData
    $BrowserName = "Edge"
} elseif (Test-Path $ChromeExe) {
    $BrowserExe  = $ChromeExe
    $BrowserData = $RealChromeData
    $BrowserName = "Chrome"
} else {
    $BrowserExe = $null
}

if ($BrowserExe) {
    $BrowserArgs = @(
        "--remote-debugging-port=9223",
        "--user-data-dir=$BrowserData",
        "--profile-directory=Default",
        "--no-first-run",
        "--no-default-browser-check",
        "--start-maximized",
        "about:blank"
    )
    Start-Process $BrowserExe -ArgumentList $BrowserArgs -WindowStyle Normal
    Start-Sleep -Seconds 3
    Write-Host "  $BrowserName launched with YOUR personal profile on port 9223 [OK]" -ForegroundColor Green
    Write-Host "  All your logins (LeetCode, YouTube, etc.) are available!" -ForegroundColor Cyan
} else {
    Write-Host "  No Edge/Chrome found. Browser worker will try to self-heal when needed." -ForegroundColor DarkYellow
}

# ---------------------------------------------
# Kill any leftover Zero workers from previous sessions.
# Without this, old Node.js/Python instances keep running and
# randomly replay their old tasks in the background.
# ---------------------------------------------
Write-Host "[cleanup] Stopping any leftover Zero worker processes..." -ForegroundColor DarkGray
# Kill old Zero Core (Node.js) — port 34567
$oldNode = Get-NetTCPConnection -LocalPort 34567 -ErrorAction SilentlyContinue | Select-Object -ExpandProperty OwningProcess
if ($oldNode) { Stop-Process -Id $oldNode -Force -ErrorAction SilentlyContinue }
# Kill old Browser Worker (Python) — port 8765
$oldBrowser = Get-NetTCPConnection -LocalPort 8765 -ErrorAction SilentlyContinue | Select-Object -ExpandProperty OwningProcess
if ($oldBrowser) { Stop-Process -Id $oldBrowser -Force -ErrorAction SilentlyContinue }
# Kill old Desktop Worker (Python) — port 8766
$oldDesktop = Get-NetTCPConnection -LocalPort 8766 -ErrorAction SilentlyContinue | Select-Object -ExpandProperty OwningProcess
if ($oldDesktop) { Stop-Process -Id $oldDesktop -Force -ErrorAction SilentlyContinue }
Start-Sleep -Seconds 2

# ---------------------------------------------
# 1. Desktop Automation Worker (Python, port 8766)
# ---------------------------------------------
Write-Host "[1/3] Starting Desktop Worker (port 8766)..." -ForegroundColor Yellow
$desktopWorkerPath = "$Root\packages\mcp-tools\desktop-tool\python"
Start-Process powershell -ArgumentList @(
    "-NoExit",
    "-Command",
    "cd '$desktopWorkerPath'; if (-not (Test-Path venv)) { python -m venv venv }; .\venv\Scripts\activate; pip install -r requirements.txt -q; python desktop_worker.py"
) -WindowStyle Normal

Start-Sleep -Seconds 2

# ---------------------------------------------
# 2. Browser Automation Worker (Python, port 8765)
# ---------------------------------------------
Write-Host "[2/3] Starting Browser Worker (port 8765)..." -ForegroundColor Yellow
$browserWorkerPath = "$Root\packages\mcp-tools\browser-tool\python"
Start-Process powershell -ArgumentList @(
    "-NoExit",
    "-Command",
    "cd '$browserWorkerPath'; if (-not (Test-Path venv)) { python -m venv venv }; .\venv\Scripts\activate; pip install -r requirements.txt -q; python -m playwright install chrome; python browser_worker.py"
) -WindowStyle Normal

Write-Host "  Waiting 8 seconds for Browser Worker and Chrome driver..." -ForegroundColor DarkGray
Start-Sleep -Seconds 8


# ---------------------------------------------
# 3. Zero Core Backend (Node.js, port 34567)
# ---------------------------------------------
Write-Host "[3/3] Starting Zero Core Backend (port 34567)..." -ForegroundColor Yellow
Start-Process powershell -ArgumentList @(
    "-NoExit",
    "-Command",
    "cd '$Root'; node 'C:\Program Files\nodejs\node_modules\npm\bin\npm-cli.js' install -q 2>NUL; node node_modules/tsx/dist/cli.mjs packages/zero-core/src/index.ts"
) -WindowStyle Normal

Write-Host "Waiting for Zero Core backend to start on port 34567..." -ForegroundColor DarkGray
$coreConnected = $false
for ($i = 0; $i -lt 15; $i++) {
    try {
        $tcp = New-Object System.Net.Sockets.TcpClient
        $tcp.Connect("127.0.0.1", 34567)
        $tcp.Close()
        $coreConnected = $true
        break
    } catch {
        Start-Sleep -Seconds 1
    }
}
if ($coreConnected) {
    Write-Host "  Zero Core connected! [OK]" -ForegroundColor Green
} else {
    Write-Host "  Zero Core is taking longer to start, opening chat anyway..." -ForegroundColor Yellow
}

# ---------------------------------------------
# 4. Open the GUI Desktop Application Window
# ---------------------------------------------
Write-Host ""
Write-Host "************************************************************" -ForegroundColor Cyan
Write-Host "*             Opening Zero Desktop App GUI...              *" -ForegroundColor Cyan
Write-Host "************************************************************" -ForegroundColor Cyan
Write-Host ""

Start-Process "msedge" -ArgumentList "--app=http://127.0.0.1:34567 --window-size=1120,760"

# Also launch interactive CLI chat interface in terminal
Write-Host "Type your instructions in the chat window that opens." -ForegroundColor White
Write-Host "Example: 'open youtube and search for the box song'" -ForegroundColor DarkGray
Write-Host ""

& node node_modules/tsx/dist/cli.mjs "$Root\chat-cli.ts"
