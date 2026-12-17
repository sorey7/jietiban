// 关窗口时，如果笔记还没写进 PDF 文件，先拦下来问一句。
// 拦截在 onCloseRequested 这一层做；用户选过「保存并关闭」或「不保存」以后，
// allowed 会翻成 true，再关就一路放行，不会反复弹。
//
// 坑（2026-11-15 修）：Tauri 的窗口操作全受 ACL 管，`core:default` 里**不含**
// close / destroy。之前这两条都被拒，异常又被 catch 吞掉，表现就是「弹窗问了，
// 选完却关不掉，点几次 X 都没用」。现在：权限已补上；万一以后又被拒，
// 走 Rust 的自定义命令 quit_app 兜底，绝不静默。
import { useEffect } from "react";
import { invoke } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { isDesktop } from "../platform/files";
import { useDoc } from "../store/doc";
import { useUi } from "../store/ui";

let allowed = false;

/** 对话框里选完了：放行，真的把窗口关掉。 */
export async function closeWindowNow(): Promise<boolean> {
  allowed = true;
  if (!isDesktop()) return true;
  try {
    await getCurrentWindow().close();
    return true;
  } catch {
    // 走兜底：自定义命令不经 ACL，一定会退。
    try {
      await invoke("quit_app");
      return true;
    } catch {
      return false;
    }
  }
}

export function useCloseGuard(): void {
  useEffect(() => {
    if (!isDesktop()) return;
    let stop: (() => void) | null = null;
    let dead = false;
    void getCurrentWindow()
      .onCloseRequested((event) => {
        if (allowed) return;
        const doc = useDoc.getState();
        // 没开文档，或者笔记已经写进 PDF 了，直接放行。
        // dirty 也算：刚写完不到两秒（自动保存还没轮到）就关窗口，那几笔也还只在内存里。
        if (!doc.id || (!doc.fileDirty && doc.dirty === 0)) return;
        event.preventDefault();
        useUi.getState().askSaveBeforeClose();
      })
      .then((fn) => {
        if (dead) fn();
        else stop = fn;
      })
      .catch(() => {
        // 拿不到窗口（比如在预览环境里），就不做拦截。
      });
    return () => {
      dead = true;
      stop?.();
    };
  }, []);
}
