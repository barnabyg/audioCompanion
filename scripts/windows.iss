[Setup]
AppId=audioCompanion{param:InstanceSuffix|}
UsePreviousLanguage=no
AppName=audioCompanion
AppVersion={#AppVersion}
DefaultDirName={localappdata}\Programs\audioCompanion
DefaultGroupName=audioCompanion
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
AllowNoIcons=yes
OutputDir=..\out
OutputBaseFilename=audioCompanion-Setup-x64
UninstallDisplayIcon={app}\audioCompanion.exe
Compression=lzma2/fast
SolidCompression=yes

[Files]
Source: "..\out\audioCompanion-win32-x64\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{group}\audioCompanion"; Filename: "{app}\audioCompanion.exe"

[Run]
Filename: "{app}\audioCompanion.exe"; Description: "Launch audioCompanion"; Flags: postinstall nowait skipifsilent
