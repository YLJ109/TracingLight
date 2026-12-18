Unicode true
RequestExecutionLevel user
ManifestDPIAware true
SetCompressor /SOLID lzma
SetDatablockOptimize on
CRCCheck force
!include "MUI2.nsh"
!include "x64.nsh"
!include "Win\COM.nsh"
!include "WordFunc.nsh"

!define NAME "溯光 TracingLight"
!define APP "${NAME}.exe"
!define ICON "TracingLight-rounded.ico"
!define REGKEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\TracingLight.Desktop"
!define MARK ".tracinglight.ini"
!define MUI_ICON "${BIN}\${ICON}"
!define MUI_UNICON "${BIN}\${ICON}"
!ifdef TEST_ROOT
  !define HOME "${TEST_ROOT}\Programs\TracingLight"
  !define LINK "${TEST_ROOT}\Desktop\${NAME}.lnk"
  !define MENU "${TEST_ROOT}\Start\${NAME}.lnk"
!else
  !define HOME "$LOCALAPPDATA\Programs\TracingLight"
  !define LINK "$DESKTOP\${NAME}.lnk"
  !define MENU "$SMPROGRAMS\${NAME}.lnk"
!endif

Name "${NAME}"
OutFile "${OUTPUT}"
InstallDir "${HOME}"
VIProductVersion "${VERSION}.0"
VIAddVersionKey "ProductName" "${NAME}"
VIAddVersionKey "FileDescription" "溯光桌面端安装程序 (x64)"
VIAddVersionKey "ProductVersion" "${VERSION}"
VIAddVersionKey "FileVersion" "${VERSION}.0"
VIAddVersionKey "LegalCopyright" "TracingLight"

!define MUI_WELCOMEPAGE_TITLE "安装溯光 TracingLight"
!define MUI_WELCOMEPAGE_TEXT "Windows x64  ·  ${VERSION}$\r$\n$\r$\n将为当前用户安装桌面客户端。升级时保留登录信息、连接设置和本地数据。$\r$\n$\r$\n请先保存作答并从系统托盘退出已安装的溯光。客户端需要 Microsoft Edge WebView2 运行时和可访问的教学服务。"
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_INSTFILES
!define MUI_FINISHPAGE_TEXT "请从开始菜单打开溯光。首次启动时，请连接学校提供的教学服务。$\r$\n$\r$\n如桌面已有同名快捷方式，安装程序会保留原快捷方式。"
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "SimpChinese"

!macro ownedFiles operation
  !insertmacro ${operation} "${APP}"
  !insertmacro ${operation} "${ICON}"
  !insertmacro ${operation} "Microsoft.Web.WebView2.Core.dll"
  !insertmacro ${operation} "Microsoft.Web.WebView2.WinForms.dll"
  !insertmacro ${operation} "WebView2Loader.dll"
  !insertmacro ${operation} "LICENSE.txt"
  !insertmacro ${operation} "NOTICE.txt"
  !insertmacro ${operation} "Uninstall.exe"
  !insertmacro ${operation} "${MARK}"
!macroend

!macro init
  SetShellVarContext current
  SetRegView 64
  StrCpy $INSTDIR "${HOME}"
  ${IfNot} ${IsNativeAMD64}
    MessageBox MB_ICONSTOP|MB_OK "请在 Windows x64 系统上安装溯光。" /SD IDOK
    Abort
  ${EndIf}
  System::Call 'kernel32::CreateMutexW(p 0,i 0,w "Local\TracingLight.Desktop.Setup") p.r0 ?e'
  Pop $1
  ${If} $1 = 183
  ${OrIf} $0 P= 0
    Abort "另一个安装或卸载任务正在进行。"
  ${EndIf}
  System::Call 'kernel32::GetFileAttributesW(w "$INSTDIR") i.r0'
  ${If} $0 != -1
    IntOp $0 $0 & 0x400
    ${If} $0 != 0
      Abort "安装目录不能为目录联接或符号链接。"
    ${EndIf}
  ${EndIf}
!macroend

Function .onInit
  !insertmacro init
FunctionEnd

Function un.onInit
  !insertmacro init
  ReadINIStr $0 "$INSTDIR\${MARK}" "desktop" "owner"
  ${If} $0 != "TracingLight.Desktop"
    Abort "未找到本程序的安装记录。"
  ${EndIf}
FunctionEnd

!macro stage name
  File "${BIN}\${name}"
!macroend
!macro backup name
  ${If} ${FileExists} "$INSTDIR\${name}"
    ClearErrors
    Rename "$INSTDIR\${name}" "$INSTDIR\.prior\${name}"
    IfErrors rollback
  ${EndIf}
!macroend
!macro commit name
  ClearErrors
  Rename "$INSTDIR\.new\${name}" "$INSTDIR\${name}"
  IfErrors undo
!macroend
!macro undo name
  ${IfNot} ${FileExists} "$INSTDIR\.new\${name}"
    Delete "$INSTDIR\${name}"
  ${EndIf}
!macroend
!macro restore name
  ${If} ${FileExists} "$INSTDIR\.prior\${name}"
    Rename "$INSTDIR\.prior\${name}" "$INSTDIR\${name}"
  ${EndIf}
  Delete "$INSTDIR\.new\${name}"
!macroend
!macro discard name
  Delete "$INSTDIR\.prior\${name}"
!macroend
!macro remove name
  Delete "$INSTDIR\${name}"
!macroend

Section "溯光桌面端"
  ${If} ${FileExists} "$INSTDIR\*.*"
    ReadINIStr $0 "$INSTDIR\${MARK}" "desktop" "owner"
    ${If} $0 != "TracingLight.Desktop"
      MessageBox MB_ICONSTOP|MB_OK "目标目录有其他文件，已停止安装。$\r$\n$INSTDIR" /SD IDOK
      Abort
    ${EndIf}
    ReadINIStr $1 "$INSTDIR\${MARK}" "desktop" "version"
    ${VersionCompare} $1 "${VERSION}" $2
    ${If} $2 = 1
      Abort "本机已安装更新版本。"
    ${EndIf}
  ${EndIf}
  IfFileExists "$INSTDIR\.new" conflict
  IfFileExists "$INSTDIR\.prior" conflict
  ClearErrors
  SetOutPath "$INSTDIR\.new"
  IfErrors conflict
  SetOverwrite off
  !insertmacro stage "${APP}"
  !insertmacro stage "${ICON}"
  !insertmacro stage "Microsoft.Web.WebView2.Core.dll"
  !insertmacro stage "Microsoft.Web.WebView2.WinForms.dll"
  !insertmacro stage "WebView2Loader.dll"
  !insertmacro stage "LICENSE.txt"
  !insertmacro stage "NOTICE.txt"
  WriteUninstaller "$INSTDIR\.new\Uninstall.exe"
  WriteINIStr "$INSTDIR\.new\${MARK}" "desktop" "owner" "TracingLight.Desktop"
  WriteINIStr "$INSTDIR\.new\${MARK}" "desktop" "version" "${VERSION}"
  SetOutPath "$INSTDIR"
  CreateDirectory "$INSTDIR\.prior"
  IfErrors rollback
  !insertmacro ownedFiles backup
  !insertmacro ownedFiles commit
  !ifndef TEST_ROOT
    ClearErrors
    WriteRegStr HKCU "${REGKEY}" "DisplayName" "${NAME}"
    WriteRegStr HKCU "${REGKEY}" "DisplayVersion" "${VERSION}"
    WriteRegStr HKCU "${REGKEY}" "Publisher" "TracingLight"
    WriteRegStr HKCU "${REGKEY}" "InstallLocation" "$INSTDIR"
    WriteRegStr HKCU "${REGKEY}" "DisplayIcon" "$INSTDIR\${ICON}"
    WriteRegStr HKCU "${REGKEY}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
    WriteRegStr HKCU "${REGKEY}" "QuietUninstallString" '"$INSTDIR\Uninstall.exe" /S'
    WriteRegDWORD HKCU "${REGKEY}" "NoModify" 1
    WriteRegDWORD HKCU "${REGKEY}" "NoRepair" 1
    IfErrors undo
  !endif
  !insertmacro ownedFiles discard
  RMDir "$INSTDIR\.prior"
  RMDir "$INSTDIR\.new"
  ${IfNot} ${FileExists} "${LINK}"
    CreateShortcut "${LINK}" "$INSTDIR\${APP}" "" "$INSTDIR\${ICON}"
  ${EndIf}
  ${IfNot} ${FileExists} "${MENU}"
    CreateShortcut "${MENU}" "$INSTDIR\${APP}" "" "$INSTDIR\${ICON}"
  ${EndIf}
  Goto done
  undo:
    !insertmacro ownedFiles undo
  rollback:
    !insertmacro ownedFiles restore
    RMDir "$INSTDIR\.prior"
    RMDir "$INSTDIR\.new"
    MessageBox MB_ICONSTOP|MB_OK "安装未完成。请检查磁盘空间并从系统托盘退出溯光后重试。" /SD IDOK
    Abort
  conflict:
    MessageBox MB_ICONSTOP|MB_OK "安装目录不可用，请检查权限或上一次安装的临时目录。" /SD IDOK
    Abort
  done:
SectionEnd

Function un.RemoveOwnedShortcut
  Pop $5
  IfFileExists "$5" 0 done
  !insertmacro ComHlpr_CreateInProcInstance ${CLSID_ShellLink} ${IID_IShellLink} r0 ""
  ${If} $0 P<> 0
    ${IUnknown::QueryInterface} $0 '("${IID_IPersistFile}",.r1)'
    ${If} $1 P<> 0
      ${IPersistFile::Load} $1 '("$5",0).r2'
      ${If} $2 = 0
        ${IShellLink::GetPath} $0 '(.r3,${NSIS_MAX_STRLEN},0,4).r2'
        ${If} $2 = 0
        ${AndIf} $3 == "$INSTDIR\${APP}"
          Delete "$5"
        ${EndIf}
      ${EndIf}
      ${IUnknown::Release} $1 ""
    ${EndIf}
    ${IUnknown::Release} $0 ""
  ${EndIf}
  done:
FunctionEnd

Section "Uninstall"
  SetOutPath "$TEMP"
  ClearErrors
  Delete "$INSTDIR\${APP}"
  IfErrors busy
  Push "${LINK}"
  Call un.RemoveOwnedShortcut
  Push "${MENU}"
  Call un.RemoveOwnedShortcut
  !insertmacro ownedFiles remove
  !ifndef TEST_ROOT
    ReadRegStr $0 HKCU "${REGKEY}" "InstallLocation"
    ${If} $0 == "$INSTDIR"
      DeleteRegKey HKCU "${REGKEY}"
    ${EndIf}
  !endif
  RMDir "$INSTDIR"
  Goto done
  busy:
    MessageBox MB_ICONSTOP|MB_OK "请从系统托盘退出溯光后再卸载。" /SD IDOK
    Abort
  done:
SectionEnd
