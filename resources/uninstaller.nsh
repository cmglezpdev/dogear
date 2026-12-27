; The installer keeps a copy of itself where the updater keeps its downloads. The library in
; %APPDATA% stays. An update runs this too, from an installer in that same folder.
!macro customUnInstall
  ${ifNot} ${isUpdated}
    RMDir /r "$LOCALAPPDATA\${APP_PACKAGE_NAME}-updater"
  ${endIf}
!macroend
