$ModelUrl = "https://huggingface.co/AtomicChat/ornith-9b-GGUF/resolve/main/ornith-9b-Q4_K_M.gguf"
$DestDir = "c:\zero agentc desktop app\models\gguf"
$DestFile = "$DestDir\ornith-9b-Q4_K_M.gguf"
$ModelFilePath = "c:\zero agentc desktop app\models\Modelfile"

if (!(Test-Path -Path $DestDir)) {
    New-Item -ItemType Directory -Path $DestDir | Out-Null
}

Write-Host "Starting download of Ornith-9B model to $DestFile..."
Write-Host "This is a 5.6GB file and may take a while."

if (Test-Path -Path $DestFile) {
    Write-Host "Model file already exists! Skipping download."
} else {
    Invoke-WebRequest -Uri $ModelUrl -OutFile $DestFile
    Write-Host "Download complete."
}

Write-Host "Importing model to Ollama as 'zero-planner'..."
try {
    ollama create zero-planner -f $ModelFilePath
    Write-Host "[SUCCESS] Model installed in Ollama successfully!"
} catch {
    Write-Host "[ERROR] Failed to run ollama create. Ensure Ollama is installed."
}

Write-Host "All model setup tasks completed."
