cd vscode
$env:NODE_OPTIONS = "--max-old-space-size=8192"
$env:VSCODE_PUBLISH_COUNTER = "1"
$env:VSCODE_ARCH = "x64"
$env:OS_NAME = "windows"
$env:VSCODE_QUALITY = "stable"
$env:RELEASE_VERSION = "1.126.0"

Write-Host "Running final packing phase..."
npm run gulp "vscode-win32-$env:VSCODE_ARCH-min-packing"
