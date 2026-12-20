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

[Tasks]
Name: "startmenu"; Description: "{cm:StartShortcut}"
Name: "desktop"; Description: "{cm:DesktopShortcut}"; Flags: unchecked

[Icons]
Name: "{group}\SINGROOM"; Filename: "{app}\SINGROOM.exe"; WorkingDir: "{app}"; Tasks: startmenu
Name: "{group}\SINGROOM Data Transfer"; Filename: "{app}\SINGROOM.exe"; Parameters: "--data"; Tasks: startmenu
Name: "{userdesktop}\SINGROOM"; Filename: "{app}\SINGROOM.exe"; WorkingDir: "{app}"; Tasks: desktop

[CustomMessages]
japanese.StartShortcut=スタートメニューにショートカットを作成する
japanese.DesktopShortcut=デスクトップにショートカットを作成する
japanese.KeepData=曲・素材・設定・履歴を含むユーザーデータを残しますか？「いいえ」を選ぶと、このインストール先のUserDataを削除します。
japanese.RemoveFailed=ユーザーデータを削除できませんでした。SINGROOMを終了し、リンクやアクセス権を確認してください。アンインストールを中止しました。
english.StartShortcut=Create Start menu shortcuts
english.DesktopShortcut=Create a desktop shortcut
english.KeepData=Keep your songs, media, settings and history? Choose No to delete UserData from this installation.
english.RemoveFailed=UserData could not be deleted. Close SINGROOM and check permissions and linked folders. Uninstall was cancelled.

[Code]
procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
var
  ExitCode: Integer;
begin
  if (CurUninstallStep <> usUninstall) or UninstallSilent or
    (not DirExists(ExpandConstant('{app}\UserData'))) then
    Exit;
  if MsgBox(CustomMessage('KeepData'), mbConfirmation, MB_YESNO or MB_DEFBUTTON1) <> IDNO then
    Exit;
  if (not Exec(ExpandConstant('{app}\SINGROOM.exe'), '--remove-data',
    ExpandConstant('{app}'), SW_HIDE, ewWaitUntilTerminated, ExitCode)) or (ExitCode <> 0) then
    RaiseException(CustomMessage('RemoveFailed'));
end;
