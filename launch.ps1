# SPDX-License-Identifier: GPL-3.0-only
$ErrorActionPreference = 'Stop'
$appRoot = $PSScriptRoot
$port = 18765
function Show-LaunchError([string] $message) {
    Add-Type -AssemblyName PresentationFramework
    [System.Windows.MessageBox]::Show($message, 'SINGROOM') | Out-Null
}
if ($env:SINGROOM_PORT -and
    (-not [int]::TryParse($env:SINGROOM_PORT, [ref]$port) -or $port -lt 1 -or $port -gt 65535)) {
    Show-LaunchError 'SINGROOM_PORT must be a number between 1 and 65535. Check the launch settings.'
    exit 1
}
$env:SINGROOM_PORT = [string]$port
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
    if (-not (Test-Path -LiteralPath (Join-Path $updateDir 'pending.json'))) {
        # Relaunch with the files that recovery just restored.
        & (Join-Path $appRoot 'launch.ps1')
        exit $LASTEXITCODE
    }
}
$listeners = [System.Net.NetworkInformation.IPGlobalProperties]::GetIPGlobalProperties().GetActiveTcpListeners()
if ($listeners.Port -contains $port) {
    Show-LaunchError "Port $port is already in use. Close the other SINGROOM or change the port, then start again."
    exit 1
}
$versionUrl = "http://127.0.0.1:${port}/api/version"
$serverProcess = $null
try {
    $env:SINGROOM_AUTO_EXIT = if ($env:SINGROOM_DESKTOP_PID) { '0' } else { '1' }
    $serverProcess = Start-Process -FilePath "$appRoot\runtime\node.exe" `
        -ArgumentList ('"' + "$appRoot\server.mjs" + '"') -WorkingDirectory $appRoot `
        -WindowStyle Hidden -PassThru
    $ready = $false
    $deadline = [DateTime]::UtcNow.AddSeconds(60)
    while ([DateTime]::UtcNow -lt $deadline -and -not $serverProcess.HasExited) {
        try {
            $response = Invoke-RestMethod -Uri $versionUrl -UseBasicParsing -TimeoutSec 2
            $ready = $response.processId -eq $serverProcess.Id
            if (-not $response.processId -and $response.version) {
                # A recovered older version lacks the identity field.
                $connection = Get-NetTCPConnection -LocalPort $port -State Listen `
                    -OwningProcess $serverProcess.Id -ErrorAction SilentlyContinue
                $ready = [bool]$connection
            }
            if ($ready) { break }
        } catch {}
        Start-Sleep -Milliseconds 500
    }
    if (-not $ready -or $serverProcess.HasExited) {
        throw 'The server could not start. Check the port and the UserData folder permissions.'
    }
    $node = Join-Path $appRoot 'runtime\node.exe'
    $browserLauncher = Join-Path $appRoot 'update-windows.mjs'
    $browserOutput = & $node $browserLauncher --open-browser $port 2>&1
    if ($LASTEXITCODE -ne 0) {
        throw (($browserOutput | Out-String).Trim() + [Environment]::NewLine +
            'ブラウザーを設定するには app\browser-settings.vbs を開いてください。')
    }
    Wait-Process -Id $serverProcess.Id
} catch {
    Show-LaunchError $_.Exception.Message
    exit 1
} finally {
    if ($serverProcess -and -not $serverProcess.HasExited) {
        Stop-Process -Id $serverProcess.Id -ErrorAction SilentlyContinue
    }
}
