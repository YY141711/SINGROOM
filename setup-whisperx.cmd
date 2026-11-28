@echo off
rem SPDX-License-Identifier: GPL-3.0-only
cd /d "%~dp0"
"%~dp0runtime\node.exe" "%~dp0alignment\setup.mjs" whisperx
set "singroomSetupCode=%errorlevel%"
if not "%singroomSetupCode%"=="0" echo Setup failed. See the message above.
pause
exit /b %singroomSetupCode%
