@echo off
rem SPDX-License-Identifier: GPL-3.0-only
setlocal
if not exist "%~dp0tool\migration-bootstrap.ps1" (
    echo Please extract the entire ZIP, then open migrate.cmd.
    pause
    exit /b 1
)
"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -ExecutionPolicy Bypass -STA -File "%~dp0tool\migration-bootstrap.ps1"
if errorlevel 1 pause
