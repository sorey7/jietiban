// 收藏夹预览缩略图（插32）：白纸底，按收藏自己的样式/内容画成一张小图；
// 手写走 renderInk（一笔一笔各带颜色粗细线型），其它对象走 objectFromFavorite + drawObjects；
// 图片直接用收藏里带的那份 base64 做 <img>。每条只画一次，按 item.id + kind + 外框缓存。
import { useLayoutEffect, useRef } from "react";
import type { FavItem } from "../store/favshape";
import { objectFromFavorite, strokesFromFavorite } from "../store/favshape";
import { renderInk } from "../ink/render";
import { DEFAULT_INK_STYLE } from "../ink/stroke";

/** 缩略图在卡片里最多占多大（CSS 像素）。 */
export const FAV_THUMB_MAX_W = 104;
export const FAV_THUMB_MAX_H = 68;
/** 极小的小件（一个点、一点短横）放大倍数封顶，别放到离谱。 */
const THUMB_K_MAX = 4;

function thumbDpr(): number {
  try {
    return Math.max(1, Math.min(2, window.devicePixelRatio || 1));
  } catch {
    return 1;
  }
}

/** 一条收藏在缩略图里的 CSS 尺寸（按外框等比适配，极小件给最小 4px）。 */
export function thumbSize(item: FavItem): { w: number; h: number } {
  const bw = Math.max(1, item.box.w || 0);
  const bh = Math.max(1, item.box.h || 0);
  const k = Math.min(FAV_THUMB_MAX_W / bw, FAV_THUMB_MAX_H / bh, THUMB_K_MAX);
  return { w: Math.max(4, Math.round(bw * k * 10) / 10), h: Math.max(4, Math.round(bh * k * 10) / 10) };
}

/**
 * 把一条收藏按 scale（一点 = 多少 CSS 像素）画到 canvas 上；
 * 内容左上角落在画布里的 (offsetX, offsetY) CSS 像素处。缩略图与悬在笔尖的幽灵共用这一份。
 */
export function paintFav(
  canvas: HTMLCanvasElement,
  item: FavItem,
  scale: number,
  cssW: number,
  cssH: number,
  offsetX: number,
  offsetY: number,
  dpr: number,
): void {
  canvas.width = Math.max(1, Math.round(cssW * dpr));
  canvas.height = Math.max(1, Math.round(cssH * dpr));
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const safeScale = scale > 0 ? scale : 1;
  // 页面点坐标：内容和纸面同一套几何，只是整体平移 offset 再乘缩放。
  const target = {
    x: offsetX / safeScale,
    y: offsetY / safeScale,
    w: item.box.w,
    h: item.box.h,
  };
  const view = { scale: safeScale, dpr };
  const style = { ...DEFAULT_INK_STYLE, pressure: false };
  if (item.kind === "stroke") {
    const strokes = strokesFromFavorite(item, target);
    renderInk(ctx, strokes, view, { style });
  } else if (item.kind !== "image") {
    const obj = objectFromFavorite(item, target);
    if (obj) renderInk(ctx, [], view, { style, objects: [obj] });
  }
  // renderInk 开头会清屏；白纸底最后垫在内容下面（destination-over 只补透明处）。
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalCompositeOperation = "destination-over";
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.globalCompositeOperation = "source-over";
  ctx.globalAlpha = 1;
}

const cache = new Map<string, HTMLCanvasElement>();

function cachedThumb(item: FavItem): HTMLCanvasElement | null {
  const dims = thumbSize(item);
  const dpr = thumbDpr();
  const key = `${item.id}|${item.kind}|${dims.w}x${dims.h}@${dpr}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const bw = Math.max(1, item.box.w || 0);
  const bh = Math.max(1, item.box.h || 0);
  const k = Math.min(FAV_THUMB_MAX_W / bw, FAV_THUMB_MAX_H / bh, THUMB_K_MAX);
  const contentW = Math.max(0, (item.box.w || 0) * k);
  const contentH = Math.max(0, (item.box.h || 0) * k);
  const ox = Math.max(0, (dims.w - contentW) / 2);
  const oy = Math.max(0, (dims.h - contentH) / 2);
  const src = document.createElement("canvas");
  paintFav(src, item, k, dims.w, dims.h, ox, oy, dpr);
  cache.set(key, src);
  return src;
}

/** 删掉一条收藏时把它的缩略图缓存一并丢掉。 */
export function forgetThumb(id: string): void {
  for (const key of [...cache.keys()]) {
    if (key.startsWith(`${id}|`)) cache.delete(key);
  }
}

export function FavThumb({ item }: { item: FavItem }) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  const dims = thumbSize(item);
  const kind = item.kind;
  const boxW = item.box.w;
  const boxH = item.box.h;
  const hasImage = kind === "image" && typeof item.content.data === "string" && item.content.data.length > 0;
  const mime = typeof item.style.mime === "string" ? item.style.mime : "image/png";

  useLayoutEffect(() => {
    if (kind === "image") return;
    const el = ref.current;
    if (!el) return;
    const src = cachedThumb(item);
    if (!src) return;
    el.width = src.width;
    el.height = src.height;
    const ctx = el.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, el.width, el.height);
    ctx.drawImage(src, 0, 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item.id, kind, boxW, boxH]);

  if (kind === "image") {
    if (!hasImage) {
      return (
        <div className="fav-thumb-missing" data-fav-thumb={item.id}>
          图片
        </div>
      );
    }
    return (
      <img
        className="fav-thumb-img"
        data-fav-thumb={item.id}
        src={`data:${mime};base64,${item.content.data as string}`}
        alt=""
        draggable={false}
        style={{ width: dims.w, height: dims.h }}
      />
    );
  }
  return (
    <canvas
      ref={ref}
      className="fav-thumb-canvas"
      data-fav-thumb={item.id}
      style={{ width: dims.w, height: dims.h }}
    />
  );
}
