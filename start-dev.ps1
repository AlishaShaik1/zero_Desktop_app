# start-dev.ps1
# This script starts all the background services needed to test Zero IDE.

Write-Host "==========================================" -ForegroundColor Cyan
Write-Host "  Starting Zero IDE Development Servers   " -ForegroundColor Cyan
Write-Host "==========================================" -ForegroundColor Cyan
Write-Host ""

# 1. Start Desktop Python Worker
Write-Host "[1/3] Starting Desktop Worker (Port 8766)..." -ForegroundColor Yellow
Start-Process powershell -ArgumentList "-NoExit", "-Command", "cd packages\mcp-tools\desktop-tool\python; if (-not (Test-Path venv)) { python -m venv venv }; .\venv\Scripts\activate; pip install -r requirements.txt; python desktop_worker.py"

# 2. Start Browser Python Worker
Write-Host "[2/3] Starting Browser Worker (Port 8765)..." -ForegroundColor Yellow
Start-Process powershell -ArgumentList "-NoExit", "-Command", "cd packages\mcp-tools\browser-tool\python; if (-not (Test-Path venv)) { python -m venv venv }; .\venv\Scripts\activate; pip install -r requirements.txt; python browser_worker.py"

# 3. Start Zero Core Backend (Node.js)
Write-Host "[3/3] Starting Zero Core Node Backend..." -ForegroundColor Yellow
Start-Process powershell -ArgumentList "-NoExit", "-Command", "yarn install; npx tsx packages\zero-core\src\server.ts"

Write-Host ""
Write-Host "All three backend services have been launched in separate windows!" -ForegroundColor Green
Write-Host "Make sure Ollama is running in your system tray." -ForegroundColor Green
Write-Host ""
Write-Host "To test the AI Core logic right now, you can run:" -ForegroundColor Cyan
Write-Host "  npx tsx eval/run-eval.ts" -ForegroundColor White
Write-Host ""
Write-Host "To build and launch the actual visual IDE interface, run:" -ForegroundColor Cyan
Write-Host "  cd zero-ide" -ForegroundColor White
Write-Host "  yarn install" -ForegroundColor White
Write-Host "  yarn gulp vscode-win32-x64" -ForegroundColor White
Write-Host ""
Write-Host "Press any key to close this launcher..."
$Host.UI.RawUI.ReadKey("NoEcho,IncludeKeyDown") | Out-Null
