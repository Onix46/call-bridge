[Setup]
AppId=CallBridge.Local
AppName=Call Bridge Local
AppVersion=0.5.0
DefaultDirName={localappdata}\Programs\CallBridge
DefaultGroupName=Call Bridge
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
OutputDir=output
OutputBaseFilename=CallBridge-Setup-0.5.0-x64
Compression=lzma2
SolidCompression=yes
UninstallDisplayName=Call Bridge Local
[Files]
Source: "stage\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs
[Icons]
Name: "{group}\Call Bridge"; Filename: "{app}\Start-CallBridge.cmd"; WorkingDir: "{app}"
Name: "{group}\Data folder"; Filename: "{app}\Open-Data.cmd"
Name: "{userdesktop}\Call Bridge"; Filename: "{app}\Start-CallBridge.cmd"; Tasks: desktopicon
[Tasks]
Name: "desktopicon"; Description: "Create a desktop shortcut"; Flags: unchecked
