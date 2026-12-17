// 关窗口 / 关标签前那一句：「要把笔记保存进 PDF 吗？」
// 三个选择：取消（回去接着写）、不保存（直接关）、保存并关闭（写进 PDF 再关）。
// 关标签和关窗口共用一个框：closeTabId 非空时关的是那个标签，不是窗口。
import { useState } from "react";
import { useDoc } from "../store/doc";
import { useUi } from "../store/ui";
import { useTabs } from "../store/tabs";
import { useFeedback } from "./feedback";
import { saveNow } from "./useSave";
import { closeWindowNow } from "./useCloseGuard";

export function AskSave() {
  const open = useUi((s) => s.askSaveOpen);
  const closeTabId = useUi((s) => s.closeTabId);
  const docTitle = useDoc((s) => s.title);
  const tabTitle = useTabs((s) => s.tabs.find((one) => one.id === closeTabId)?.title ?? "");
  const [busy, setBusy] = useState(false);
  if (!open) return null;

  const showingTab = closeTabId !== null;
  const title = showingTab ? tabTitle || docTitle : docTitle;
  const dismiss = () => useUi.getState().dismissAskSave();

  /** 真正落地那一步：关标签只关标签，关窗口才关窗口。 */
  const closeShown = async (): Promise<boolean> => {
    if (closeTabId) {
      useTabs.getState().closeTab(closeTabId);
      return true;
    }
    return closeWindowNow();
  };

  const cancel = () => {
    if (busy) return;
    dismiss();
  };

  const discard = async () => {
    if (busy) return;
    dismiss();
    if (closeTabId) {
      // 用户选了不保存：内存里这几笔不往资料库里写，笔迹.json 保持原样。
      useTabs.getState().closeTab(closeTabId, { discard: true });
      return;
    }
    if (!(await closeWindowNow())) {
      useFeedback
        .getState()
        .toast("窗口没能关掉。请再点一次右上角的 X；要是还关不掉，说明程序卡住了。", "warn");
    }
  };

  const save = async () => {
    setBusy(true);
    const result = await saveNow();
    if (!result.ok) {
      setBusy(false);
      // 「被别的程序改过」「备份没写成」这两种，保存那一步已经说了原因，别再盖一句笼统的。
      if (result.reason !== "conflict" && result.reason !== "backupFailed") {
        useFeedback
          .getState()
          .toast("没有保存成功。文件可能被别的程序占着（比如 Acrobat 正开着），关掉它再来，或者选「不保存」。", "error");
      }
      return;
    }
    dismiss();
    if (!(await closeShown())) {
      setBusy(false);
      useFeedback.getState().toast("笔记已经存进 PDF 了，但窗口没能关掉，请再点一次右上角的 X。", "warn");
    }
  };

  return (
    <div className="modal-mask" onPointerDown={(e) => e.target === e.currentTarget && cancel()}>
      <div className="modal-card" role="dialog" aria-modal="true" data-ask-save="1">
        <h3 className="modal-title">
          {showingTab ? "关掉这个标签前，要把笔记保存进 PDF 吗？" : "要把笔记保存进 PDF 吗？"}
        </h3>
        <p className="modal-hint">
          《{title}》还有笔记没写进文件。点「保存并关闭」就存进这份 PDF，下次打开接着写；
          点「不保存」这些笔记只留在解题板自己的资料库里。
        </p>
        <div className="modal-actions">
          <button className="btn" disabled={busy} onClick={cancel} data-act="cancel">
            取消
          </button>
          <button className="btn" disabled={busy} onClick={() => void discard()} data-act="discard">
            不保存
          </button>
          <button className="btn is-primary" disabled={busy} onClick={() => void save()} data-act="save">
            {busy ? "正在保存…" : "保存并关闭"}
          </button>
        </div>
      </div>
    </div>
  );
}
