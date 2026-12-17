// 自动保存：停笔一小会儿就把这一整本的笔迹和批注写到盘上，诊断信息里的时间跟着更新。
import { useEffect, useRef } from "react";
import { useDoc } from "../store/doc";
import { useLibrary } from "../store/library";
import { saveObjects } from "../store/annotationFiles";
import { settingNumber, useSettings } from "../store/settings";
import { MSG, useFeedback } from "./feedback";

/** 存完给一句「已存到本机 12:34」，同一分钟里不重复刷屏。 */
function announceSaved(): void {
  const now = new Date();
  const hhmm = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
  const text = MSG.savedAt(hhmm);
  const feedback = useFeedback.getState();
  const last = feedback.toasts[feedback.toasts.length - 1];
  if (last && last.text === text) return;
  feedback.toast(text, "done");
}

export function useAutoSave(): void {
  const docId = useDoc((s) => s.id);
  const dirty = useDoc((s) => s.dirty);
  const ink = useDoc((s) => s.ink);
  const objects = useDoc((s) => s.objects);
  const seconds = settingNumber(useSettings((s) => s.values), "autoSaveSeconds", 2);

  const pageOrder = useDoc((s) => s.pageOrder);
  const orderSignature = useRef("");
  const orderReady = useRef(false);

  // 换文档时先把基准记下来（读到什么就是什么，不用写回）。
  useEffect(() => {
    const now = useDoc.getState();
    orderSignature.current = `${now.pageOrder.join(",")}|${JSON.stringify(now.aliases)}|${JSON.stringify(now.vRots)}`;
    orderReady.current = Boolean(docId);
  }, [docId]);

  // 删页、拖动调序、复制页之后就落盘，下次打开还是这个顺序。
  // 复制页（插2）还多带 aliases/vRots 两样：不写进去，关掉重开那一页就没了。
  const aliases = useDoc((s) => s.aliases);
  const vRots = useDoc((s) => s.vRots);
  useEffect(() => {
    if (!docId || !orderReady.current) return;
    const sig = `${pageOrder.join(",")}|${JSON.stringify(aliases)}|${JSON.stringify(vRots)}`;
    if (sig === orderSignature.current) return;
    orderSignature.current = sig;
    void useLibrary.getState().updateEntry(docId, { pageOrder, aliases, vRots });
    // 页序存进库了，但 PDF 文件里还是旧的：关文件时要问一句。
    useDoc.getState().markFileDirty();
  }, [docId, pageOrder, aliases, vRots]);

  useEffect(() => {
    if (!docId || dirty === 0) return;
    const timer = window.setTimeout(() => {
      const state = useDoc.getState();
      if (!state.id) return;
      const id = state.id;
      const snapshot = state.ink;
      const annotations = state.objects;
      const page = state.currentPage;
      void (async () => {
        try {
          await useLibrary.getState().saveInk(id, snapshot);
          await saveObjects(id, annotations);
          state.markSaved();
          // 这一步只把笔记存进了资料库副本，PDF 文件本身还是旧的。
          state.markFileDirty();
          await useLibrary.getState().updateEntry(id, { lastPage: page, pageCount: state.pageCount });
          announceSaved();
        } catch {
          // 存不进去就等下一次改动再试，界面上不会因为一次失败就打断写字。
        }
      })();
    }, Math.max(1, seconds) * 1000);
    return () => window.clearTimeout(timer);
  }, [docId, dirty, ink, objects, seconds]);
}
