Unicode true
RequestExecutionLevel user
ManifestDPIAware true
!include "MUI2.nsh"
!include "x64.nsh"
!include "FileFunc.nsh"
!include "WordFunc.nsh"

!define APP "Studio Board"
!define UNINSTALL "Software\Microsoft\Windows\CurrentVersion\Uninstall\StudioBoard"
!define RUN "Software\Microsoft\Windows\CurrentVersion\Run"
Name "Studio Board"
OutFile "${OUTPUT}"
!ifdef ISOLATED_TEST
InstallDir "$TEMP\StudioBoard-Isolated"
!else
InstallDir "$LOCALAPPDATA\Programs\Studio Board"
!endif
SetCompressor zlib
VIProductVersion "${VERSION}.0"
VIAddVersionKey "ProductName" "Studio Board"
VIAddVersionKey "ProductVersion" "${VERSION}"
VIAddVersionKey "FileDescription" "Studio Board Setup"
VIAddVersionKey "FileVersion" "${VERSION}.0"
VIAddVersionKey "LegalCopyright" "AydheDev"
!define MUI_ICON "Studio.ico"
!define MUI_UNICON "Studio.ico"
!define MUI_ABORTWARNING
!define MUI_WELCOMEPAGE_TITLE "Install Studio Board ${VERSION}"
!define MUI_WELCOMEPAGE_TEXT "Install Studio Board for this Windows account. Your projects and conversations stay on this PC.$\r$\n$\r$\nSetup includes .NET, Node.js and a private copy of Codex CLI. Use Microsoft Edge WebView2 and sign in to Codex on this PC to run agents.$\r$\n$\r$\nStudio Board checks GitHub for verified updates when you launch it."
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_INSTFILES
!define MUI_FINISHPAGE_RUN "$INSTDIR\Studio Board.exe"
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"

!macro checkClosed
!ifndef ISOLATED_TEST
    System::Call 'kernel32::OpenMutexW(i 0x100000, i 0, w "Local\StudioBoard.Desktop.v2") p.r0'
    ${If} $0 != 0
        System::Call 'kernel32::CloseHandle(p r0)'
        MessageBox MB_ICONEXCLAMATION|MB_OK "Exit Studio Board from the system tray first. Finish any active work before exiting." /SD IDOK
        SetErrorLevel 2
        Abort
    ${EndIf}
!endif
!macroend
Function .onInit
    ${IfNot} ${RunningX64}
        MessageBox MB_ICONSTOP|MB_OK "Studio Board requires 64-bit Windows." /SD IDOK
        Abort
    ${EndIf}
    SetRegView 64
    !insertmacro checkClosed
FunctionEnd
Function un.onInit
    SetRegView 64
    !insertmacro checkClosed
FunctionEnd

Section "Studio Board"
    !insertmacro checkClosed
    ${If} ${FileExists} "$INSTDIR\Studio Board.exe"
        ${GetFileVersion} "$INSTDIR\Studio Board.exe" $0
        ${VersionCompare} "$0" "${VERSION}.0" $1
        ${If} $1 == 1
            MessageBox MB_ICONEXCLAMATION|MB_OK "A newer Studio Board is already installed." /SD IDOK
            SetErrorLevel 3
            Abort
        ${EndIf}
    ${EndIf}
    SetOutPath "$INSTDIR\runtime"
    File "/oname=node.exe" "${NODE}"
    SetOutPath "$INSTDIR\runtime\codex"
    File /r "${CODEX}\*.*"
    SetOutPath "$INSTDIR\Licenses"
    File "Licenses\*.txt"
    File "${NOTICES}\*.txt"
    SetOutPath "$INSTDIR"
    File "Guide.md"
    File "/oname=Studio Board.exe" "${EXE}"
!ifdef ISOLATED_TEST
    FileOpen $0 "$INSTDIR\isolated-test.marker" w
    FileClose $0
!else
    Delete "$INSTDIR\isolated-test.marker"
!endif
    WriteUninstaller "$INSTDIR\Uninstall.exe"
!ifndef ISOLATED_TEST
    CreateShortcut "$SMPROGRAMS\Studio Board.lnk" "$INSTDIR\Studio Board.exe"
    CreateShortcut "$DESKTOP\Studio Board.lnk" "$INSTDIR\Studio Board.exe"
    WriteRegStr HKCU "${UNINSTALL}" "DisplayName" "Studio Board"
    WriteRegStr HKCU "${UNINSTALL}" "DisplayVersion" "${VERSION}"
    WriteRegStr HKCU "${UNINSTALL}" "Publisher" "AydheDev"
    WriteRegStr HKCU "${UNINSTALL}" "InstallLocation" "$INSTDIR"
    WriteRegStr HKCU "${UNINSTALL}" "DisplayIcon" "$INSTDIR\Studio Board.exe"
    WriteRegStr HKCU "${UNINSTALL}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
    WriteRegDWORD HKCU "${UNINSTALL}" "NoModify" 1
    WriteRegDWORD HKCU "${UNINSTALL}" "NoRepair" 1
    ReadRegStr $0 HKCU "${RUN}" "StudioBoard"
    ${If} $0 != ""
        WriteRegStr HKCU "${RUN}" "StudioBoard" '"$INSTDIR\Studio Board.exe"'
    ${EndIf}
!endif
SectionEnd

Section "Uninstall"
    !insertmacro checkClosed
!ifndef ISOLATED_TEST
    ReadRegStr $0 HKCU "${RUN}" "StudioBoard"
    ${If} $0 == '"$INSTDIR\Studio Board.exe"'
        DeleteRegValue HKCU "${RUN}" "StudioBoard"
    ${EndIf}
    DeleteRegKey HKCU "${UNINSTALL}"
    Delete "$SMPROGRAMS\Studio Board.lnk"
    Delete "$DESKTOP\Studio Board.lnk"
!endif
    Delete "$INSTDIR\isolated-test.marker"
    Delete "$INSTDIR\Studio Board.exe"
    Delete "$INSTDIR\Studio Board.exe.previous"
    Delete "$INSTDIR\Guide.md"
    Delete "$INSTDIR\runtime\node.exe"
    RMDir /r "$INSTDIR\runtime\codex"
    RMDir "$INSTDIR\runtime"
    Delete "$INSTDIR\Licenses\Codex-license.txt"
    Delete "$INSTDIR\Licenses\Codex-notice.txt"
    Delete "$INSTDIR\Licenses\LICENSE.txt"
    Delete "$INSTDIR\Licenses\NOTICE.txt"
    Delete "$INSTDIR\Licenses\markdown-licenses.txt"
    Delete "$INSTDIR\Licenses\node-licenses.txt"
    Delete "$INSTDIR\Licenses\Node-runtime.txt"
    Delete "$INSTDIR\Licenses\DotNet-license.txt"
    Delete "$INSTDIR\Licenses\DotNet-notices.txt"
    Delete "$INSTDIR\Licenses\NSIS.txt"
    RMDir "$INSTDIR\Licenses"
    Delete "$INSTDIR\Uninstall.exe"
    RMDir "$INSTDIR"
SectionEnd
