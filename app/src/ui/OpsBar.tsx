// 操作栏（S39b）：非书写时的操作搬到屏幕的边上 ——
// 缩小·百分比·放大·适应宽度·适应页面、翻页 / 缩略图、页码、保存、以及「⋯」（唯一的功能入口）。
//
// 它是**浮层**，不进文档流：出现 / 收起都不改页面尺寸、不改缩放，纸一格都不动。
// 位置在设置里选（上 / 左 / 右，第 49 项）；书写时自动收起、抬笔就回来（第 50 项）。
// 收起只发生在「笔落在纸上」的那一刻，落笔瞬间它只会消失、绝不会跳出来盖住刚写的字。
import { useEffect, useRef, useState } from "react";
import { useDoc } from "../store/doc";
import { Icon } from "./icons";
import { resolveOpsSide } from "../store/layout";
import { settingBool, settingText, useSettings } from "../store/settings";
import { useUi } from "../store/ui";
import { jumpToPage } from "./viewScroll";
import { pickAndOpen } from "./useOpenDoc";
import { SaveState } from "./StatusBar";
import { TrayMenu } from "./TrayMenu";
import { TrayPager } from "./TrayPager";
import { TrayZoom } from "./TrayOps";
import { PopVeil } from "./PopVeil";

export function OpsBar({ onOpenSettings }: { onOpenSettings: () => void }) {
  const values = useSettings((s) => s.values);
  // 设置里选的是「想要贴哪条边」；最终贴哪条边要跟铅笔盒商量（S39c）——
  // 两条都选同一条竖边时，操作栏让到对面，不然按钮互相压住。
  const wanted = settingText(values, "opsBarSide", "top");
  const side = resolveOpsSide(
    settingText(values, "penTraySide", "bottom"),
    settingBool(values, "penTrayVisible", true),
    wanted,
  );
  // 插20：默认不再「书写时自动收起」——落笔抬笔不再闪。fallback 与设置项的 def 保持一致。
  const autoHide = settingBool(values, "opsBarAutoHide", false);
  const pageCount = useDoc((s) => s.pageCount);
  const currentPage = useDoc((s) => s.currentPage);
  const [menuOpen, setMenuOpen] = useState(false);
  const [pageText, setPageText] = useState<string | null>(null);
  const [writing, setWriting] = useState(false);
  const showTimer = useRef<number | null>(null);

  // 落笔收起、抬笔露出来。抬笔后等 140ms 再露，免得连续两笔之间闪一下。
  useEffect(() => {
    if (!autoHide) {
      setWriting(false);
      return;
    }
    const clearTimer = () => {
      if (showTimer.current) window.clearTimeout(showTimer.current);
      showTimer.current = null;
    };
    const onDown = (e: PointerEvent) => {
      const el = e.target instanceof Element ? e.target : null;
      // 点的是栏自己（或者它弹出来的菜单）不算书写
      if (el?.closest(".ops-bar") || el?.closest(".tray-menu") || el?.closest(".tray-sub")) return;
      // 只有落在纸上才算：滚轮条上的空白、面板里点来点去都不该把它收走
      if (!el?.closest(".canvas-scroll")) return;
      clearTimer();
      setWriting(true);
    };
    const onUp = () => {
      clearTimer();
      showTimer.current = window.setTimeout(() => setWriting(false), 140);
    };
    window.addEventListener("pointerdown", onDown, true);
    window.addEventListener("pointerup", onUp, true);
    window.addEventListener("pointercancel", onUp, true);
    return () => {
      clearTimer();
      window.removeEventListener("pointerdown", onDown, true);
      window.removeEventListener("pointerup", onUp, true);
      window.removeEventListener("pointercancel", onUp, true);
    };
  }, [autoHide]);

  // 插34：「⋯」菜单开着时 —— Esc 关；点菜单和 `⋯` 自己以外的任何地方也关（点操作栏别的按钮 = 关菜单并照常执行它；
  // 点纸面由 PopVeil 吃掉这一下，只关菜单、不落笔）。`.tray-sub` 是「插入」子菜单（菜单的兄弟）。
  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenuOpen(false);
    };
    const onDown = (e: PointerEvent) => {
      const el = e.target instanceof Element ? e.target : null;
      if (el?.closest(".tray-menu") || el?.closest(".tray-sub") || el?.closest(".ops-more")) return;
      setMenuOpen(false);
    };
    window.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onDown, true);
    return () => {
      window.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onDown, true);
    };
  }, [menuOpen]);

  if (pageCount <= 0) return null;
  // 菜单开着时强制可见：点一半被收走是最气人的那种。
  const hidden = autoHide && writing && !menuOpen;

  return (
    <div
      className={`ops-bar side-${side} ${hidden ? "is-hidden" : ""} ${menuOpen ? "has-float" : ""}`}
      data-ops-side={side}
      data-ops-side-wanted={wanted}
      data-ops-hidden={hidden ? "1" : "0"}
    >
      <TrayZoom />
      <span className="ops-sep" />
      <TrayPager />
      {pageText !== null ? (
        <input
          className="tray-page-input ops-page-input"
          value={pageText}
          autoFocus
          onChange={(e) => setPageText(e.target.value.replace(/[^\d]/g, ""))}
          onBlur={() => setPageText(null)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              const n = Math.min(pageCount, Math.max(1, Number(pageText) || 1));
              jumpToPage(n);
              setPageText(null);
            }
            if (e.key === "Escape") setPageText(null);
          }}
        />
      ) : (
        <button
          type="button"
          className="tray-page ops-page"
          onClick={() => setPageText(String(currentPage))}
          title="点一下可以输入页码跳过去"
        >
          {currentPage}/{pageCount}
        </button>
      )}
      <span className="ops-sep" />
      <SaveState />
      <span className="ops-sep" />
      {/* 收藏夹入口（插32）：点开预览弹窗；「⋯」里那条旧的还在，打开的同一个弹窗。 */}
      <button
        type="button"
        className="ops-favorites"
        data-ops-favorites="1"
        onClick={() => useUi.getState().openFavorites()}
        title="收藏夹：点开看收藏的标注，点一下预览就能放到纸上"
        aria-label="收藏夹"
      >
        <Icon name="bookmark" size={16} />
      </button>
      <button
        type="button"
        className={`tray-more ops-more ${menuOpen ? "is-on" : ""}`}
        onClick={() => setMenuOpen((v) => !v)}
        title="全部功能都在这里"
        aria-label="全部功能"
        data-thumb-toggle="1"
      >
        ⋯
      </button>
      {menuOpen && (
        <>
          <PopVeil onDismiss={() => setMenuOpen(false)} />
          <TrayMenu
            onClose={() => setMenuOpen(false)}
            onOpenFile={() => void pickAndOpen()}
            onExport={() => useUi.getState().openExport()}
            onSettings={onOpenSettings}
          />
        </>
      )}
    </div>
  );
}
