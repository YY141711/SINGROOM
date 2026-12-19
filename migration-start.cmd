@echo off
rem SPDX-License-Identifier: GPL-3.0-only
setlocal
set "TOOL_ROOT=%~dp0tool"
if not exist "%TOOL_ROOT%\migration-bootstrap.ps1" set "TOOL_ROOT=%~dp0."
if not exist "%TOOL_ROOT%\migration-bootstrap.ps1" (
    echo Please extract the entire ZIP, then open migrate.cmd.
    pause
    exit /b 1
)
"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -ExecutionPolicy Bypass -STA -File "%TOOL_ROOT%\migration-bootstrap.ps1"
if errorlevel 1 pause
