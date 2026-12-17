; S34 段3：修 Tauri 自带 APP_ASSOCIATE / APP_UNASSOCIATE 的「备份键陷阱」
;
; 陷阱机理（2026-11-27 沙盒实测坐实）：
;   APP_ASSOCIATE 把 .pdf 上一个默认值存进值名 JietiBan.PDF_backup，
;   APP_UNASSOCIATE 卸载时原样写回。第二次安装时「上一个值」已经是我们自己，
;   于是备份里存的也是自己，卸载后 .pdf 默认值指向一个已被删掉的类名 —— 悬空。
;
; 修法：装前把「指向我们自己」的那个默认值先归一成真·原始值（或清空），
;       让宏随后的备份记下真原件；卸前把备份值对齐当前真实归属，
;       别人接手的默认值一个字节都不动。
; 只写 HKCU：installMode = currentUser，与 APP_ASSOCIATE 落点一致。
; 所有分支都先确认「我们确实装过」（类键有描述），没装过就一个键都不碰。

!define JTB_PDF_KEY "Software\Classes\.pdf"
!define JTB_PDF_PROGID "JietiBan.PDF"
!define JTB_PDF_BAK "JietiBan.PDF_backup"
!define JTB_CLS_KEY "Software\Classes\JietiBan.PDF"

; —— 装前：归一架空的默认值 ——
; 情形 a：默认值是别人 ⇒ 什么都不动（宏自己会备份它）
; 情形 b：默认值是我们，备份里是真原件 ⇒ 先把默认值还原成真原件，宏再备份一次
; 情形 c：默认值是我们，备份是空或也是我们 ⇒ 清空默认值（空默认值 = 无关联）
!macro NSIS_HOOK_PREINSTALL
  ReadRegStr $R0 HKCU "${JTB_PDF_KEY}" ""
  StrCmp $R0 "${JTB_PDF_PROGID}" 0 jtb_pre_end
    ReadRegStr $R1 HKCU "${JTB_PDF_KEY}" "${JTB_PDF_BAK}"
    StrCmp $R1 "" 0 jtb_pre_hasbak
      DeleteRegValue HKCU "${JTB_PDF_KEY}" ""
      Goto jtb_pre_end
    jtb_pre_hasbak:
      StrCmp $R1 "${JTB_PDF_PROGID}" 0 jtb_pre_restore
        DeleteRegValue HKCU "${JTB_PDF_KEY}" ""
        Goto jtb_pre_end
      jtb_pre_restore:
        WriteRegStr HKCU "${JTB_PDF_KEY}" "" "$R1"
  jtb_pre_end:
!macroend

; —— 卸前：把备份值对齐当前真实归属 ——
; 默认值还是我们 ⇒ 不动，宏会按备份写回真原件
; 默认值已被别人接手（或已空）⇒ 把备份值改成那个值，卸载写回等于没动
!macro NSIS_HOOK_PREUNINSTALL
  ReadRegStr $R1 HKCU "${JTB_CLS_KEY}" ""
  StrCmp $R1 "" jtb_un_end
    ReadRegStr $R0 HKCU "${JTB_PDF_KEY}" ""
    StrCmp $R0 "${JTB_PDF_PROGID}" jtb_un_end
      WriteRegStr HKCU "${JTB_PDF_KEY}" "${JTB_PDF_BAK}" "$R0"
  jtb_un_end:
!macroend

; —— 卸后：双保险 ——
; 类键已删的前提下：默认值仍指向我们 ⇒ 删掉这个悬空值；
; 顺带清掉不带真信息的备份值（空 / 是我们自己）。
!macro NSIS_HOOK_POSTUNINSTALL
  ReadRegStr $R1 HKCU "${JTB_CLS_KEY}" ""
  StrCmp $R1 "" 0 jtb_post_end
    ReadRegStr $R0 HKCU "${JTB_PDF_KEY}" ""
    StrCmp $R0 "${JTB_PDF_PROGID}" 0 jtb_post_bak
      DeleteRegValue HKCU "${JTB_PDF_KEY}" ""
    jtb_post_bak:
    ReadRegStr $R2 HKCU "${JTB_PDF_KEY}" "${JTB_PDF_BAK}"
    StrCmp $R2 "" 0 jtb_post_bak2
      DeleteRegValue HKCU "${JTB_PDF_KEY}" "${JTB_PDF_BAK}"
      Goto jtb_post_end
    jtb_post_bak2:
      StrCmp $R2 "${JTB_PDF_PROGID}" 0 jtb_post_end
        DeleteRegValue HKCU "${JTB_PDF_KEY}" "${JTB_PDF_BAK}"
  jtb_post_end:
!macroend
