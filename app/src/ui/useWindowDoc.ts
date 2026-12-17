// 新窗口是带 `?doc=<文档 id>` 起来的（S15 多窗口）：资料库读好了就把那一份打开。
//
// 为什么不走「打开文件」对话框：新窗口是从主窗口「挪」过来的，用户要的就是这一份，
// 再让他挑一次文件没有意义，也会挑错。
import { useEffect } from "react";
import { useLibrary } from "../store/library";
import { openFromLibrary } from "./useOpenDoc";
import { useFeedback } from "./feedback";
import { isDesktop } from "../platform/files";

/** StrictMode 下 effect 会跑两遍，这里挡住，免得同一份被打开两次。 */
let taken = false;

export function useWindowDoc(): void {
  const status = useLibrary((s) => s.status);

  useEffect(() => {
    if (taken || !isDesktop()) return;
    const id = new URLSearchParams(window.location.search).get("doc");
    if (!id) return;
    if (status === "needRoot") {
      // 资料库还没设位置：这时开不了，说清楚，别停在一张空白页上让人以为文档没了。
      taken = true;
      useFeedback.getState().toast("这个窗口要打开的那份文档还没找到资料库，先在主窗口里打开一次。", "error");
      return;
    }
    if (status !== "ready") return;
    taken = true;
    const entry = useLibrary.getState().entries.find((one) => one.id === id);
    if (!entry) {
      useFeedback.getState().toast("这个窗口要打开的那份文档已经不在资料库里了。", "error");
      return;
    }
    void openFromLibrary(entry);
  }, [status]);
}
