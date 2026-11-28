@echo off
rem SPDX-License-Identifier: GPL-3.0-only
cd /d "%~dp0"
echo Optional PESTO pitch re-analysis. Environment: about 0.6-2.1 GB including shared PyTorch.
echo Register a trusted local checkpoint in SINGROOM after installation.
"%~dp0runtime\node.exe" "%~dp0alignment\setup.mjs" ai-scoring
set "singroomSetupCode=%errorlevel%"
if not "%singroomSetupCode%"=="0" echo Setup failed. See the message above.
pause
exit /b %singroomSetupCode%
