# download-model.ps1
# Downloads the Ornith 9B model using BITS and shows live progress
# Called by chat-cli.ts during first-time setup

param(
    [string]$Url,
    [string]$Destination
)

$ErrorActionPreference = "Stop"

Write-Host "   Starting BITS download..." -ForegroundColor Cyan
$job = Start-BitsTransfer -Source $Url -Destination $Destination -Asynchronous

while ($job.JobState -notin @("Transferred", "Error")) {
    if ($job.BytesTotal -gt 0) {
        $pct = [math]::Round(($job.BytesTransferred / $job.BytesTotal) * 100, 1)
        $mbDone = [math]::Round($job.BytesTransferred / 1048576)
        $mbTotal = [math]::Round($job.BytesTotal / 1048576)
        Write-Host "`r   Progress: [$pct%] ($mbDone / $mbTotal MB)  " -NoNewline
    } else {
        Write-Host "`r   Connecting...  " -NoNewline
    }
    Start-Sleep -Seconds 1
    $job = Get-BitsTransfer -JobId $job.JobId
}

if ($job.JobState -eq "Transferred") {
    Complete-BitsTransfer -BitsJob $job
    Write-Host ""
    Write-Host "   Download complete!" -ForegroundColor Green
    exit 0
} else {
    Write-Host ""
    Write-Host "   BITS download failed: $($job.ErrorDescription)" -ForegroundColor Red
    Remove-BitsTransfer -BitsJob $job -ErrorAction SilentlyContinue
    exit 1
}
