// 键盘快捷键：设置里改的键立刻生效，在输入框里打字时不会误触发。
import { useEffect } from "react";
import { actionForCombo, aliasForCombo, comboFromEvent } from "../store/shortcuts";
import { shortcutMap, useSettings } from "../store/settings";
import { useDoc } from "../store/doc";
import { removeObject, selectObject } from "../store/objects";
import { deleteStrokes } from "../store/lasso";
import { useUi } from "../store/ui";
import { useClipboard } from "../store/clipboard";
import { useFavHover } from "../store/favHover";
import { useFeedback } from "./feedback";
import { exportNow } from "./useExport";
import { saveCurrent } from "./useSave";
import { pickAndOpen } from "./useOpenDoc";
import { jumpToPage } from "./viewScroll";
import { redoOnce, undoOnce } from "./historyActions";

function typingInField(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el) return false;
  const tag = el.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || el.isContentEditable;
}

/** 有没有对话框/抽屉盖在纸上。方向键在浮层开着的时候不许翻页，否则在对话框里按左右会翻走后面的卷子。 */
function overlayOnTop(): boolean {
  return !!document.querySelector(".modal-mask, .drawer-mask");
}

/**
 * 撤销、重做以前有一份写死的 Ctrl+Z / Ctrl+Y / Ctrl+Shift+Z（不看设置表），
 * 于是「设置里把撤销改成别的键」之后老 Ctrl+Z 还在撤销 —— 改了等于没改（S16 修的就是这条）。
 * 现在一律走设置表：显式绑定查不到才去查隐式别名；两者都没有就不认。
 * 「设置文件被写坏也能撤销」由 store/settings.ts 的 shortcutMap() 兜底（空值才补默认键），
 * 不会再出现「用户改走了、旧键又活过来」。
 */


export function useShortcuts(closeOverlays: () => void): void {
  const values = useSettings((s) => s.values);

  useEffect(() => {
    const map = shortcutMap(values);
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      const editing = typingInField(event.target);
      const combo = comboFromEvent(event);
      // 方向键翻页（S28）：← → 一次一页，单页视图里最常用。
      // 以前一个方向键都没绑，单页模式下只有 ‹ › 两个小按钮能翻。
      if (
        !editing &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.altKey &&
        !event.shiftKey &&
        (event.key === "ArrowLeft" || event.key === "ArrowRight")
      ) {
        const live = useDoc.getState();
        if (live.pageCount > 0 && !overlayOnTop()) {
          event.preventDefault();
          const step = event.key === "ArrowRight" ? 1 : -1;
          const target = Math.min(live.pageCount, Math.max(1, live.currentPage + step));
          // 已经到头就什么都不做：不许把页码算成 0 或 pageCount+1。
          if (target !== live.currentPage) jumpToPage(target);
        }
        return;
      }
      // 撤销、重做和其它操作走同一张设置表；表里没有才看隐式别名（Ctrl+Y 之类）。
      const resolved = actionForCombo(map, combo) ?? aliasForCombo(map, combo);
      // 在输入框里打字时只放行撤销/重做（不许在书签命名框里按 ← 把卷子翻走）。
      const action = resolved && (!editing || resolved === "undo" || resolved === "redo") ? resolved : null;
      if (!action) return;
      const doc = useDoc.getState();
      const feedback = useFeedback.getState();

      switch (action) {
        case "openFile":
          event.preventDefault();
          void pickAndOpen();
          return;
        case "save":
          event.preventDefault();
          void saveCurrent();
          return;
        case "exportPdf":
          event.preventDefault();
          void exportNow();
          return;
        case "undo":
          event.preventDefault();
          undoOnce();
          return;
        case "redo":
          event.preventDefault();
          redoOnce();
          return;
        case "toolPen":
          doc.setTool("pen");
          return;
        case "toolHighlighter":
          doc.setTool("highlighter");
          return;
        case "toolEraser":
          doc.setTool("eraser");
          return;
        case "widthDown":
          doc.setWidth(Math.max(0.6, doc.width - 0.4));
          return;
        case "widthUp":
          doc.setWidth(Math.min(12, doc.width + 0.4));
          return;
        case "pageUp":
          event.preventDefault();
          jumpToPage(Math.max(1, doc.currentPage - 1));
          return;
        case "pageDown":
          event.preventDefault();
          jumpToPage(Math.min(doc.pageCount, doc.currentPage + 1));
          return;
        case "zoomIn":
          event.preventDefault();
          doc.setZoom(doc.zoom * 1.15);
          return;
        case "zoomOut":
          event.preventDefault();
          doc.setZoom(doc.zoom / 1.15);
          return;
        case "fitWidth":
          event.preventDefault();
          doc.setZoom(doc.zoom, "width");
          return;
        case "actualSize":
          event.preventDefault();
          doc.setZoom(100, "free");
          return;
        case "addBookmark": {
          event.preventDefault();
          if (doc.pageCount === 0) return;
          useUi.getState().openTab("bookmark");
          useUi.getState().askBookmarkName(doc.currentPage);
          return;
        }
        case "find":
          event.preventDefault();
          if (doc.pageCount === 0) return;
          useUi.getState().openTab("search");
          return;
        case "print":
          event.preventDefault();
          if (doc.pageCount === 0) return;
          useUi.getState().openPrint();
          return;
        case "insertBlank":
          event.preventDefault();
          feedback.toast("插入空白页还没做，这一项留到下一轮。", "warn");
          return;
        case "cancel":
          closeOverlays();
          return;
        case "toggleInvert": {
          event.preventDefault();
          if (doc.pageCount === 0) return;
          const on = useSettings.getState().values.invertPage === true;
          useSettings.getState().setValue("invertPage", !on);
          feedback.toast(on ? "反色关掉了，回到白纸黑字。" : "反色开了：只改屏幕，导出的 PDF / PNG 还是原来的颜色。", "done");
          return;
        }
        default:
          return;
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [values, closeOverlays]);

  // 批注对象：删掉键删选中的那个，Esc 取消选中。这两下不占快捷键表，到处都能用。
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (typingInField(event.target)) return;
      const state = useDoc.getState();
      if (event.key === "Escape") {
        // 收藏夹悬在笔尖（插32）：Esc 退出悬停，什么都不放。
        if (useFavHover.getState().itemId !== null) {
          event.preventDefault();
          useFavHover.getState().end();
          return;
        }
        if (state.selected) {
          event.preventDefault();
          selectObject(state.selected.page, null);
          return;
        }
        // 套索（S37）：Esc 收掉圈选，不用去点「取消选择」。
        if (useUi.getState().inkGroup) {
          event.preventDefault();
          useUi.getState().selectInkGroup(null, null);
        }
        return;
      }
      if (event.key === "Delete" || event.key === "Backspace") {
        // 套索圈中的一片笔迹（S37）：Delete 整片删掉，一条撤销就能全回来。
        const group = useUi.getState().inkGroup;
        if (group) {
          event.preventDefault();
          deleteStrokes(group.page, group.ids);
          useUi.getState().selectInkGroup(null, null);
          return;
        }
        const selected = state.selected;
        if (!selected) return;
        event.preventDefault();
        removeObject(selected.page, selected.id, "删除批注");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // 复制 / 粘贴一条批注：Ctrl+C 复制选中的那条，Ctrl+V 原位贴到当前页，
  // Ctrl+Shift+V（或「⋯」里的「批量粘贴…」）一次贴到多页。
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (typingInField(event.target)) return;
      if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
      const key = (event.key || "").toLowerCase();
      if (key === "c" && !event.shiftKey) {
        if (!useDoc.getState().selected) return;
        event.preventDefault();
        if (useClipboard.getState().copy()) {
          useFeedback.getState().toast("复制好了：Ctrl+V 贴到这一页，Ctrl+Shift+V 批量贴到多页。", "done");
        }
        return;
      }
      if (key === "v") {
        event.preventDefault();
        if (event.shiftKey) {
          if (useClipboard.getState().ready) useUi.getState().openBatch();
          else useFeedback.getState().toast("还没有复制过东西，先选中一条按 Ctrl+C。", "warn");
          return;
        }
        const what = useClipboard.getState().pasteHere();
        useFeedback
          .getState()
          .toast(what ? `贴上了：${what}。` : "还没有复制过东西，先选中一条按 Ctrl+C。", what ? "done" : "warn");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}
