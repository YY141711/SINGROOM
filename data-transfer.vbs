' SPDX-License-Identifier: GPL-3.0-only
Set sh = CreateObject("WScript.Shell")
Set fs = CreateObject("Scripting.FileSystemObject")
root = fs.GetParentFolderName(WScript.ScriptFullName)
sh.Run """" & fs.GetParentFolderName(root) & "\SINGROOM.exe"" --data", 1, False
