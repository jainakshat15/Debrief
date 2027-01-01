; Uninstalling also removes what the app downloaded: speech models, AI models with their engine, and recordings it was
; still working on. Not when a new version replaces the old one (/UPDATE).
!macro NSIS_HOOK_POSTUNINSTALL
  ${If} $UpdateMode <> 1
    SetShellVarContext current
    ; The engine keeps its files locked while it runs. Only ours: another program may use one with the same name.
    ; (Asked through CIM: this is a 32-bit program, which can't see where a 64-bit one runs from.)
    nsExec::Exec `powershell -NoProfile -NonInteractive -Command "Get-CimInstance Win32_Process | Where-Object { $$_.Name -eq 'llama-server.exe' -and $$_.ExecutablePath -like '$LOCALAPPDATA\${BUNDLEID}\*' } | ForEach-Object { Stop-Process -Id $$_.ProcessId -Force }"`
    Pop $0
    StrCpy $1 0
    ${Do}
      RMDir /r "$LOCALAPPDATA\${BUNDLEID}\models"
      RMDir /r "$LOCALAPPDATA\${BUNDLEID}\ai"
      RMDir /r "$LOCALAPPDATA\${BUNDLEID}\jobs"
      ${IfNot} ${FileExists} "$LOCALAPPDATA\${BUNDLEID}\models\*.*"
      ${AndIfNot} ${FileExists} "$LOCALAPPDATA\${BUNDLEID}\ai\*.*"
      ${AndIfNot} ${FileExists} "$LOCALAPPDATA\${BUNDLEID}\jobs\*.*"
        ${ExitDo}
      ${EndIf}
      IntOp $1 $1 + 1
      Sleep 500
    ${LoopUntil} $1 >= 20
  ${EndIf}
!macroend
