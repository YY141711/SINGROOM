# SPDX-License-Identifier: GPL-3.0-only
$ErrorActionPreference = 'Stop'
$appRoot = $PSScriptRoot
$browserCandidates = @("${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe", "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe", "$env:ProgramFiles\Google\Chrome\Application\chrome.exe")
$browserExe = $browserCandidates | Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1
if (-not $browserExe) { Add-Type -AssemblyName PresentationFramework; [System.Windows.MessageBox]::Show('Microsoft Edge or Google Chrome is required.', 'SINGROOM'); exit 1 }
$env:SINGROOM_AUTO_EXIT = '1'
$serverProcess = Start-Process -FilePath "$appRoot\runtime\node.exe" -ArgumentList ('"' + "$appRoot\server.mjs" + '"') -WorkingDirectory $appRoot -WindowStyle Hidden -PassThru
$ready = $false
$deadline = [DateTime]::UtcNow.AddSeconds(60)
while ([DateTime]::UtcNow -lt $deadline -and -not $serverProcess.HasExited) {
    try {
        $response = Invoke-WebRequest -Uri 'http://127.0.0.1:18765/api/version' -UseBasicParsing -TimeoutSec 2
        if ($response.StatusCode -eq 200) { $ready = $true; break }
    } catch {}
    Start-Sleep -Milliseconds 500
}
if (-not $ready -or $serverProcess.HasExited) { Stop-Process -Id $serverProcess.Id -ErrorAction SilentlyContinue; Add-Type -AssemblyName PresentationFramework; [System.Windows.MessageBox]::Show('Server startup failed. Check whether SINGROOM is already running.', 'SINGROOM'); exit 1 }
$browserArgs = '--user-data-dir="' + "$appRoot\..\UserData\data\browser-profile" + '" --no-first-run --app=http://localhost:18765'
try {
    Start-Process -FilePath $browserExe -ArgumentList $browserArgs
    Wait-Process -Id $serverProcess.Id
} finally {
    Stop-Process -Id $serverProcess.Id -ErrorAction SilentlyContinue
}
