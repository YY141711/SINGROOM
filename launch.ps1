# SPDX-License-Identifier: GPL-3.0-only
$ErrorActionPreference = 'Stop'
$appRoot = $PSScriptRoot
$updateDir = Join-Path (Split-Path -Parent $appRoot) '.singroom-update'
if (Test-Path -LiteralPath (Join-Path $updateDir 'pending.json')) {
    # Use a disposable runtime so Windows can replace the installed node.exe.
    $helper = Join-Path $updateDir ("recover-" + [guid]::NewGuid().ToString('N') + ".exe")
    $lock = $null
    try {
        $lock = [System.IO.File]::Open((Join-Path $updateDir 'recovery.lock'), 'OpenOrCreate', 'ReadWrite', 'None')
        Copy-Item -LiteralPath "$appRoot\runtime\node.exe" -Destination $helper
        & $helper "$appRoot\update-package.mjs" --recover
        if ($LASTEXITCODE -eq 2) {
            Add-Type -AssemblyName PresentationFramework
            [System.Windows.MessageBox]::Show('An update is still running. Please wait.', 'SINGROOM')
            exit 2
        }
        if ($LASTEXITCODE -ne 0) { throw 'Recovery failed' }
    } catch {
        Add-Type -AssemblyName PresentationFramework
        [System.Windows.MessageBox]::Show('Recovery failed. Keep UserData and .singroom-update. See LAUNCHER.md.', 'SINGROOM')
        exit 1
    } finally {
        if (Test-Path -LiteralPath $helper) { Remove-Item -LiteralPath $helper -ErrorAction SilentlyContinue }
        if ($lock) { $lock.Dispose() }
    }
}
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
