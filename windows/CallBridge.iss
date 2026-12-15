#ifndef StageDirectory
  #define StageDirectory "stage"
#endif
[Setup]
SetupIconFile=CallBridge.ico
UninstallDisplayIcon={app}\CallBridgeTray.exe
AppId=CallBridge.Local
AppName=Call Bridge Server
AppVersion=0.60.3
AppMutex=Local\CallBridge.Tray.v1
DefaultDirName={localappdata}\Programs\CallBridge
DefaultGroupName=Call Bridge
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
OutputDir=output
OutputBaseFilename=CallBridge-Setup-0.60.3-x64
Compression=lzma2
SolidCompression=yes
UninstallDisplayName=Call Bridge Server
[Languages]
Name: "russian"; MessagesFile: "compiler:Languages\Russian.isl"
[Files]
Source: "{#StageDirectory}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs
[Icons]
Name: "{group}\Call Bridge"; Filename: "{app}\CallBridgeTray.exe"; WorkingDir: "{app}"
Name: "{group}\Папка данных"; Filename: "{app}\Open-Data.cmd"
Name: "{userdesktop}\Call Bridge"; Filename: "{app}\CallBridgeTray.exe"; WorkingDir: "{app}"; Tasks: desktopicon
Name: "{userstartup}\Call Bridge"; Filename: "{app}\CallBridgeTray.exe"; Parameters: "--background"; WorkingDir: "{app}"; Tasks: autostart
Name: "{group}\Состояние сети"; Filename: "powershell.exe"; Parameters: "-NoProfile -File ""{app}\Network-Settings.ps1"" -Action Status"; WorkingDir: "{app}"
Name: "{group}\Мастер настройки сети"; Filename: "{app}\Start-NetworkWizard.cmd"; WorkingDir: "{app}"
[Tasks]
Name: "autostart"; Description: "Запускать Call Bridge при входе в Windows"; Flags: unchecked
Name: "desktopicon"; Description: "Создать ярлык на рабочем столе"; Flags: unchecked

[Run]
Filename: "{app}\CallBridgeTray.exe"; Description: "Открыть Call Bridge"; WorkingDir: "{app}"; Flags: shellexec nowait postinstall skipifsilent

