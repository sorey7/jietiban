// 右键点纸面冒出来的页面菜单（S35）：复制这一页、顺时针转 90°。
// 复制页原来藏在缩略图格子上的小按钮里（PageTools.tsx），用户 2026-11-19 说「他的习惯是右键那页」，
// 所以入口搬到这儿；缩略图那边的小按钮同时撤掉，免得同一个功能两个地方。
// 位置就在鼠标那儿（fixed），点别处 / 按 Esc 收起来。
import { useEffect } from "react";
import { useDoc } from "../store/doc";
import { useUi } from "../store/ui";
import { jumpToPage } from "./viewScroll";

export function PageMenu() {
  const at = useUi((s) => s.pageMenu);
  const close = useUi((s) => s.closePageMenu);

  useEffect(() => {
    if (!at) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [at, close]);

  if (!at) return null;
  const display = at.display;

  const dup = () => {
    close();
    void useDoc
      .getState()
      .duplicatePageAt(display)
      .then((page) => {
        if (page) jumpToPage(page);
      });
  };

  return (
    <>
      <div className="obj-menu-veil" onPointerDown={close} onContextMenu={(e) => e.preventDefault()} />
      <div className="obj-menu page-menu" style={{ left: at.x, top: at.y }} role="menu">
        <button
          type="button"
          className="obj-menu-item"
          data-act="dup-page"
          // 说清楚复制出来的是空白的：他每次都要「题面再来一份、手写清空」（S35）。
          title={`把第 ${display + 1} 页的题面复制一份插在它后面，新页不带手写和批注`}
          onClick={dup}
        >
          复制这一页（新页不带手写）
        </button>
        <button
          type="button"
          className="obj-menu-item"
          data-act="rot-page"
          title={`把第 ${display + 1} 页顺时针转 90°`}
          onClick={() => {
            close();
            useDoc.getState().rotatePageAt(display);
          }}
        >
          顺时针转 90°
        </button>
      </div>
    </>
  );
}
