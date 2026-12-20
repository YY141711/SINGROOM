; SPDX-License-Identifier: GPL-3.0-only
[Setup]
AppId=SINGROOM
AppName=SINGROOM
AppVersion={#Version}
DefaultDirName={localappdata}\Programs\SINGROOM
DefaultGroupName=SINGROOM
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
SetupIconFile={#DesktopIcon}
UninstallDisplayIcon={app}\SINGROOM.exe
OutputDir={#Output}
OutputBaseFilename=SINGROOM-v{#Version}-Windows-x64-Setup
Compression=lzma2
SolidCompression=yes
CloseApplications=yes
RestartApplications=no

[Languages]
Name: "japanese"; MessagesFile: "compiler:Languages\Japanese.isl"
Name: "english"; MessagesFile: "compiler:Default.isl"

[Files]
Source: "{#Payload}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs; Excludes: "start.cmd"

[Icons]
Name: "{group}\SINGROOM"; Filename: "{app}\SINGROOM.exe"; WorkingDir: "{app}"
Name: "{group}\SINGROOM Data Transfer"; Filename: "{app}\SINGROOM.exe"; Parameters: "--data"
