$Models = @(
    @{
        Name = "zero-runner-2b"
        Url  = "https://huggingface.co/bartowski/Qwen_Qwen3.5-2B-GGUF/resolve/main/Qwen_Qwen3.5-2B-Q4_K_M.gguf"
        Dest = "c:\zero agentc desktop app\models\gguf\Qwen3.5-2B-Q4_K_M.gguf"
    },
    @{
        Name = "zero-runner-0.8b"
        Url  = "https://huggingface.co/lmstudio-community/Qwen3.5-0.8B-GGUF/resolve/main/Qwen3.5-0.8B-Q4_K_M.gguf"
        Dest = "c:\zero agentc desktop app\models\gguf\Qwen3.5-0.8B-Q4_K_M.gguf"
    }
)

$DestDir = "c:\zero agentc desktop app\models\gguf"
if (!(Test-Path -Path $DestDir)) { New-Item -ItemType Directory -Path $DestDir | Out-Null }

foreach ($model in $Models) {
    Write-Host "Downloading $($model.Name) Q4_K_M..."
    if (!(Test-Path -Path $model.Dest)) {
        Invoke-WebRequest -Uri $model.Url -OutFile $model.Dest
    }
    else {
        Write-Host "File already exists, skipping download."
    }

    $modelfilePath = "c:\zero agentc desktop app\models\Modelfile_$($model.Name)"
    $modelfileContent = "FROM `"$($model.Dest)`"`nTEMPLATE `"<|im_start|>user\n{{ .Prompt }}<|im_end|>\n<|im_start|>assistant\n`""
    Set-Content -Path $modelfilePath -Value $modelfileContent

    Write-Host "Importing $($model.Name) to Ollama..."
    try {
        ollama create $model.Name -f $modelfilePath
        Write-Host "[SUCCESS] Installed $($model.Name)"
    }
    catch {
        Write-Host "[ERROR] Failed to install $($model.Name)"
    }
}
Write-Host "Parallel models setup complete."
