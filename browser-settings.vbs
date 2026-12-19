' SPDX-License-Identifier: GPL-3.0-only
Set sh = CreateObject("WScript.Shell")
Set fs = CreateObject("Scripting.FileSystemObject")
root = fs.GetParentFolderName(WScript.ScriptFullName)
sh.Run "powershell.exe -NoProfile -STA -ExecutionPolicy Bypass -File """ & root & "\browser-settings.ps1""", 0, False

