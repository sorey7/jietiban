// 收藏夹「悬在笔尖」的幽灵（插32）：只在 favHover 有值时挂出来，不接事件、不进文档、不进撤销栈。
// 左上角 = 指针在纸上的页面坐标；原尺寸（item.box）；指针移动只改 transform，不重渲染 React。
// 外框用虚线 outline + 左上角一个圆点，让「从左上角落点」一眼看见。
import { useLayoutEffect, useMemo, useRef } from "react";
import type { RefObject } from "react";
import { useFavorites } from "../store/favorites";
import { useFavHover } from "../store/favHover";
import type { FavItem } from "../store/favshape";
import { paintFav } from "./FavThumb";

interface Props {
  /** 当前这一页的原件页号（和笔迹/批注同一套键）。 */
  pageKey: number;
  /** 一点多少屏幕像素。 */
  scale: number;
  shellRef: RefObject<HTMLDivElement | null>;
}

function ghostSize(item: FavItem, scale: number): { w: number; h: number } {
  return { w: Math.max(1, (item.box.w || 0) * scale), h: Math.max(1, (item.box.h || 0) * scale) };
}

function ghostDpr(): number {
  try {
    return Math.max(1, Math.min(2, window.devicePixelRatio || 1));
  } catch {
    return 1;
  }
}

export function FavGhostLayer({ pageKey, scale, shellRef }: Props) {
  const itemId = useFavHover((s) => s.itemId);
  const items = useFavorites((s) => s.items);
  const item = useMemo(
    () => (itemId ? items.find((one) => one.id === itemId) ?? null : null),
    [itemId, items],
  );
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  // 条目被删掉/找不到：直接退出悬停。
  useLayoutEffect(() => {
    if (itemId && !item) useFavHover.getState().end();
  }, [itemId, item]);

  const dims = item ? ghostSize(item, scale) : { w: 1, h: 1 };
  const kind = item?.kind ?? "";
  const boxW = item?.box.w ?? 0;
  const boxH = item?.box.h ?? 0;

  // 画幽灵位图：只在条目 / 缩放变化时画一次；指针移动只改 transform。
  useLayoutEffect(() => {
    if (!item || item.kind === "image") return;
    const el = canvasRef.current;
    if (!el) return;
    paintFav(el, item, scale, dims.w, dims.h, 0, 0, ghostDpr());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [itemId, kind, boxW, boxH, scale, dims.w, dims.h]);

  // 指针移动：把指针在纸上的位置写进 transform（左上角贴指针）。
  useLayoutEffect(() => {
    if (!item) return;
    const shell = shellRef.current;
    const wrap = wrapRef.current;
    if (!shell || !wrap) return;
    const place = (e: PointerEvent) => {
      const r = shell.getBoundingClientRect();
      if (r.width < 2 || r.height < 2) {
        wrap.style.display = "none";
        wrap.dataset.visible = "0";
        return;
      }
      if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) {
        wrap.style.display = "none";
        wrap.dataset.visible = "0";
        return;
      }
      const px = (e.clientX - r.left) / scale;
      const py = (e.clientY - r.top) / scale;
      wrap.style.display = "block";
      wrap.style.transform = `translate(${(px * scale).toFixed(2)}px, ${(py * scale).toFixed(2)}px)`;
      wrap.dataset.visible = "1";
      wrap.dataset.pageX = String(Math.round(px * 100) / 100);
      wrap.dataset.pageY = String(Math.round(py * 100) / 100);
      wrap.dataset.pageKey = String(pageKey);
    };
    window.addEventListener("pointermove", place, true);
    return () => window.removeEventListener("pointermove", place, true);
  }, [item, scale, pageKey, shellRef, dims.w, dims.h]);

  if (!item) return null;

  const data = item.kind === "image" && typeof item.content.data === "string" ? item.content.data : "";
  const mime = typeof item.style.mime === "string" ? item.style.mime : "image/png";

  return (
    <div
      ref={wrapRef}
      className="fav-ghost"
      data-fav-ghost="1"
      data-fav-ghost-id={item.id}
      data-visible="0"
      style={{ width: dims.w, height: dims.h, display: "none" }}
    >
      {item.kind === "image" ? (
        data ? (
          <img className="fav-ghost-img" src={`data:${mime};base64,${data}`} alt="" draggable={false} />
        ) : null
      ) : (
        <canvas ref={canvasRef} className="fav-ghost-canvas" />
      )}
      <span className="fav-ghost-dot" aria-hidden="true" />
      <span className="fav-ghost-tag" aria-hidden="true">
        点纸面放下 · Esc 取消
      </span>
    </div>
  );
}
