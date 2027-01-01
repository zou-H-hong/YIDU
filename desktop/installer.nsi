Unicode true
RequestExecutionLevel user
ManifestDPIAware true
SetCompressor /SOLID lzma
SetCompressorDictSize 16
!include "MUI2.nsh"
!include "x64.nsh"

!define KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\com.yidu.canvas"
Name "已读"
OutFile "${OUTPUT}"
InstallDir "$LOCALAPPDATA\Programs\YIDU"
InstallDirRegKey HKCU "${KEY}" "InstallLocation"
VIProductVersion "${VERSION}.0"
VIAddVersionKey "ProductName" "已读"
VIAddVersionKey "ProductVersion" "${VERSION}"
VIAddVersionKey "FileVersion" "${VERSION}"
VIAddVersionKey "FileDescription" "已读 Windows x64 安装程序"
VIAddVersionKey "LegalCopyright" "Copyright © 2027 葓hong (zou-H-hong)"

!define MUI_ICON "yidu.ico"
!define MUI_UNICON "yidu.ico"
!define MUI_ABORTWARNING
!define MUI_DIRECTORYPAGE_TEXT_TOP "将为当前用户安装已读 ${VERSION}，并在桌面和开始菜单创建快捷方式。首次安装请选择空文件夹。升级时请先退出已读，保留原安装位置。"
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!define MUI_FINISHPAGE_RUN "$INSTDIR\YIDU.exe"
!insertmacro MUI_PAGE_FINISH
!define MUI_UNCONFIRMPAGE_TEXT_TOP "将移除已读程序和安装时创建的快捷方式。你的本机画布、阅读进度和备份会保留。请先保存笔记并退出已读。"
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "SimpChinese"

Function .onInit
  ${IfNot} ${RunningX64}
    MessageBox MB_ICONSTOP "已读需要 64 位 Windows 系统。" /SD IDOK
    Abort
  ${EndIf}
FunctionEnd

; 不强行结束进程，避免中断退出保存。
!macro CheckClosed
  ${If} ${FileExists} "$INSTDIR\YIDU.exe"
    System::Call 'kernel32::CreateFileW(w "$INSTDIR\YIDU.exe", i 0x40000000, i 0, p 0, i 3, i 0, p 0) p.r0'
    ${If} $0 == -1
      MessageBox MB_ICONSTOP "无法更新程序文件。请保存画布，完全退出已读后重试。" /SD IDOK
      Abort
    ${EndIf}
    System::Call 'kernel32::CloseHandle(p r0)'
  ${EndIf}
!macroend

!macro AddLink DIR FLAG
  ${IfNot} ${FileExists} "${DIR}\已读.lnk"
    ClearErrors
    CreateShortcut "${DIR}\已读.lnk" "$INSTDIR\YIDU.exe"
    ${IfNot} ${Errors}
      WriteRegDWORD HKCU "${KEY}" "${FLAG}" 1
    ${EndIf}
  ${EndIf}
!macroend

Section "已读"
  ReadRegStr $1 HKCU "${KEY}" "InstallLocation"
  ${If} $1 != ""
    ${If} $1 != $INSTDIR
      MessageBox MB_ICONSTOP "请在原安装目录 $1 升级。要更换位置，请先卸载已读。" /SD IDOK
      Abort
    ${EndIf}
    !insertmacro CheckClosed
  ${Else}
    FindFirst $0 $1 "$INSTDIR\*"
    ${DoWhile} $1 != ""
      ${If} $1 != "."
      ${AndIf} $1 != ".."
        FindClose $0
        MessageBox MB_ICONSTOP "该文件夹已有文件。请重新选择一个空文件夹，避免覆盖其他内容。" /SD IDOK
        Abort
      ${EndIf}
      FindNext $0 $1
    ${Loop}
    FindClose $0
  ${EndIf}

  SetOutPath "$INSTDIR"
  File /r "${APP}\*"
  SetOutPath "$INSTDIR"
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  WriteRegStr HKCU "${KEY}" "DisplayName" "已读"
  WriteRegStr HKCU "${KEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${KEY}" "Publisher" "葓hong (zou-H-hong)"
  WriteRegStr HKCU "${KEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${KEY}" "DisplayIcon" "$INSTDIR\YIDU.exe"
  WriteRegStr HKCU "${KEY}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegStr HKCU "${KEY}" "QuietUninstallString" '"$INSTDIR\Uninstall.exe" /S'
  WriteRegDWORD HKCU "${KEY}" "NoModify" 1
  WriteRegDWORD HKCU "${KEY}" "NoRepair" 1
  WriteRegDWORD HKCU "${KEY}" "EstimatedSize" ${SIZE_KB}
  !insertmacro AddLink "$SMPROGRAMS" "MenuLink"
  !insertmacro AddLink "$DESKTOP" "DesktopLink"
SectionEnd

Section "Uninstall"
  ReadRegStr $1 HKCU "${KEY}" "InstallLocation"
  ${If} $1 != $INSTDIR
    MessageBox MB_ICONSTOP "安装位置与记录不符，卸载已取消。" /SD IDOK
    Abort
  ${EndIf}
  !insertmacro CheckClosed
  ; 只删除本版打包时列出的文件。保留用户添加的文件与应用数据。
  !include "${REMOVE_LIST}"
  ReadRegDWORD $0 HKCU "${KEY}" "MenuLink"
  ${If} $0 == 1
    Delete "$SMPROGRAMS\已读.lnk"
  ${EndIf}
  ReadRegDWORD $0 HKCU "${KEY}" "DesktopLink"
  ${If} $0 == 1
    Delete "$DESKTOP\已读.lnk"
  ${EndIf}
  DeleteRegKey HKCU "${KEY}"
  Delete "$INSTDIR\Uninstall.exe"
  RMDir "$INSTDIR"
SectionEnd
