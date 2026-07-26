# Skip removing vscode directory to save time

Write-Host "Downloading jq.exe..."
Invoke-WebRequest -Uri "https://github.com/jqlang/jq/releases/download/jq-1.7.1/jq-win64.exe" -OutFile "jq.exe"

$env:PATH = "$((Get-Item .).FullName);" + $env:PATH
$env:SHOULD_BUILD="yes"
$env:CI_BUILD="no"
$env:OS_NAME="windows"
$env:VSCODE_ARCH="x64"
$env:VSCODE_QUALITY="stable"

Write-Host "Starting build via Git Bash..."
& "C:\Program Files\Git\bin\bash.exe" -c "./get_repo.sh && ./build.sh"
