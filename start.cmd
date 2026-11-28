@echo off
rem SPDX-License-Identifier: GPL-3.0-only
cd /d "%~dp0"
start "" wscript.exe "%~dp0launch.vbs"
exit /b
