// 在页上右键点一条批注 / 一笔手写时冒出来的小菜单（插33：统一「添加进收藏夹」入口）。
// 位置就是鼠标那儿（fixed，夹到视口内），点别处 / 按 Esc 收起来。
// 菜单目标由 `objMenu.target` 显式给（不依赖 selected：非选择工具下不切选中也能弹）。
import { useEffect } from "react";
import type { Stroke } from "../ink/types";
import type { PageObject } from "../objects/types";
import { useDoc } from "../store/doc";
import { useUi } from "../store/ui";
import { useFavorites } from "../store/favorites";
import { useClipboard } from "../store/clipboard";
import { bakeObject } from "../store/objects";
import { useFeedback } from "./feedback";

/** 菜单定位夹到视口内用的估算尺寸（6 项满菜单 232×260；笔迹菜单更矮，夹出来一样在视口内）。 */
const MENU_W = 232;
const MENU_H = 260;

export function ObjectMenu() {
  const at = useUi((s) => s.objMenu);
  const close = useUi((s) => s.closeObjMenu);
  const openBatch = useUi((s) => s.openBatch);
  const openFavorites = useUi((s) => s.openFavorites);
  const selected = useDoc((s) => s.selected);
  const objects = useDoc((s) => s.objects);
  const ink = useDoc((s) => s.ink);
  const toast = useFeedback((s) => s.toast);

  useEffect(() => {
    if (!at) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [at, close]);

  if (!at) return null;

  // 目标：优先用显式 target（右键命中时给的）；旧调用没带 target 时回退到 selected（老行为）。
  let page: number | null = null;
  let obj: PageObject | null = null;
  let stroke: Stroke | null = null;
  if (at.target) {
    page = at.target.page;
    if (at.target.kind === "object") {
      obj = (objects[at.target.page] ?? []).find((one) => one.id === at.target!.id) ?? null;
    } else {
      stroke = (ink[at.target.page] ?? []).find((one) => one.id === at.target!.id) ?? null;
    }
    if (!obj && !stroke) return null;
  } else {
    if (!selected) return null;
    page = selected.page;
    obj = (objects[selected.page] ?? []).find((one) => one.id === selected.id) ?? null;
    if (!obj) return null;
  }

  const target = at.target ? { page: at.target.page, id: at.target.id } : page !== null && obj ? { page, id: obj.id } : undefined;
  const left = Math.max(8, Math.min(at.x, window.innerWidth - MENU_W - 8));
  const top = Math.max(8, Math.min(at.y, window.innerHeight - MENU_H - 8));

  /** 点「添加进收藏夹」：对象走 addFromObject，笔迹走 addStroke（分别落成 kind=object / kind=stroke）。 */
  const keep = async () => {
    close();
    const fav = useFavorites.getState();
    const saved = obj ? await fav.addFromObject(obj) : stroke ? await fav.addStroke(stroke) : null;
    if (saved) toast(`「${saved.name}」添加进收藏夹了。`, "done");
  };

  const openFav = () => {
    close();
    openFavorites();
  };

  const favButton = (
    <button type="button" className="obj-menu-item" onClick={keep} data-act="fav">
      添加进收藏夹
    </button>
  );

  const openFavButton = (
    <button type="button" className="obj-menu-item" data-act="open-fav" onClick={openFav}>
      打开收藏夹…
    </button>
  );

  // ---------- 笔迹目标：只有收藏两项（剪贴板不支持笔迹，不显示复制/粘贴/批量粘贴） ----------
  if (!obj) {
    return (
      <>
        <div className="obj-menu-veil" onPointerDown={close} onContextMenu={(e) => e.preventDefault()} />
        <div className="obj-menu" style={{ left, top }} role="menu" data-target-kind="stroke">
          {favButton}
          {openFavButton}
        </div>
      </>
    );
  }

  const copy = () => {
    close();
    if (useClipboard.getState().copy(target)) toast("复制好了。按 Ctrl+V 贴到当前页，或者用「批量粘贴」一次贴到多页。", "done");
  };

  const paste = () => {
    close();
    const what = useClipboard.getState().pasteHere();
    toast(what ? `贴上了：${what}。` : "还没有复制过东西，先选中一条按 Ctrl+C。", what ? "done" : "warn");
  };

  // ---------- 对象目标（7 类批注）：沿用全套项 ----------
  return (
    <>
      <div className="obj-menu-veil" onPointerDown={close} onContextMenu={(e) => e.preventDefault()} />
      <div className="obj-menu" style={{ left, top }} role="menu" data-target-kind="object">
        {/* 压制（S36）：白块并进纸里，盖住的内容再也不会被误挪开。只有形状（白块）才有这一项。 */}
        {obj.kind === "shape" && (
          <button
            type="button"
            className="obj-menu-item"
            data-act="bake"
            onClick={() => {
              const pg = page;
              const id = obj.id;
              close();
              if (pg !== null && bakeObject(pg, id)) toast("压好了：这一块并进纸里了，选不中也拖不动。按 Ctrl+Z 还能撤回来。", "done");
            }}
          >
            压制进页面（固定住）
          </button>
        )}
        {favButton}
        <button type="button" className="obj-menu-item" onClick={copy} data-act="copy">
          复制（Ctrl+C）
        </button>
        <button type="button" className="obj-menu-item" onClick={paste} data-act="paste">
          粘贴到这一页（Ctrl+V）
        </button>
        <button
          type="button"
          className="obj-menu-item"
          data-act="batch"
          onClick={() => {
            close();
            // 非选择工具下没有 selected：把目标显式交给 copy（插33）。
            useClipboard.getState().copy(target);
            openBatch();
          }}
        >
          批量粘贴到多页…
        </button>
        {openFavButton}
      </div>
    </>
  );
}
