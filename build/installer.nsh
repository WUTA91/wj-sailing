; 逐风·浮山湾 — branded NSIS welcome & finish pages
; (included by electron-builder's assisted installer template)

!macro customWelcomePage
  !define MUI_WELCOMEPAGE_TITLE_3LINES
  !define MUI_WELCOMEPAGE_TITLE "逐风·浮山湾"
  !define MUI_WELCOMEPAGE_TEXT "写实 3D 无动力帆船 · 自由航行$\r$\n$\r$\n本向导将把《逐风·浮山湾》安装到你的电脑。$\r$\n安装完成后，从桌面或开始菜单启动，在青岛奥帆中心 1 号下水岸线解缆启航。$\r$\n$\r$\n点击「下一步」继续。"
  !insertmacro MUI_PAGE_WELCOME
!macroend

!macro customFinishPage
  Function StartApp
    ${if} ${isUpdated}
      StrCpy $1 "--updated"
    ${else}
      StrCpy $1 ""
    ${endif}
    ${StdUtils.ExecShellAsUser} $0 "$launchLink" "open" "$1"
  FunctionEnd

  !define MUI_FINISHPAGE_TITLE_3LINES
  !define MUI_FINISHPAGE_TITLE "已就绪，可以启航"
  !define MUI_FINISHPAGE_TEXT "《逐风·浮山湾》已安装完成。$\r$\n桌面与开始菜单已创建快捷方式。$\r$\n$\r$\n风、帆与浮山湾的涌浪都在等你。"
  !define MUI_FINISHPAGE_RUN
  !define MUI_FINISHPAGE_RUN_FUNCTION "StartApp"
  !define MUI_FINISHPAGE_RUN_TEXT "立即启动《逐风·浮山湾》"
  !insertmacro MUI_PAGE_FINISH
!macroend
