# SPDX-License-Identifier: GPL-3.0-only
param([switch]$SmokeTest)
$ErrorActionPreference = 'Stop'
try {
    $scriptPath = Join-Path $PSScriptRoot 'migration-window.ps1'
    if (-not (Test-Path -LiteralPath $scriptPath)) { throw 'Extract the entire ZIP before starting the migration tool.' }
    $source = [IO.File]::ReadAllText($scriptPath, [Text.Encoding]::UTF8)
    if ($SmokeTest) {
        $source = $source.Replace('[System.Windows.Forms.Application]::Run($form)', '$form.Add_Shown({ $form.Close() }); [System.Windows.Forms.Application]::Run($form); Write-Output "Migration window startup OK"')
    }
    & ([scriptblock]::Create($source)) -ToolRoot $PSScriptRoot
} catch {
    $detail = ($_ | Out-String) + "`r`n" + $_.ScriptStackTrace
    $log = Join-Path $PSScriptRoot 'migration-startup-error.txt'
    try { [IO.File]::WriteAllText($log, $detail, [Text.Encoding]::UTF8) } catch {}
    if ($SmokeTest) { Write-Error $detail; exit 1 }
    try {
        Add-Type -AssemblyName System.Windows.Forms
        [System.Windows.Forms.MessageBox]::Show("SINGROOM migration could not start.`r`n`r`n$detail`r`nLog: $log", 'SINGROOM migration error') | Out-Null
    } catch { Write-Host $detail; Read-Host 'Press Enter to close' }
    exit 1
}
