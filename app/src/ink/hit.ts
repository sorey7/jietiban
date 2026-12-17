// 「这一下点在谁身上」：给「选择」工具找笔迹用（S29 要能选中一笔去改线型/改颜色）。
//
// 只按**原始取样点**算距离（不重跑采样、不碰 ink/stroke.ts 的几何），
// 所以和橡皮的命中判定是两套独立的东西，谁改谁都不会影响对方。
import type { Stroke } from "./types";

/** 点到线段 ab 的距离（页面坐标）。 */
function segDistance(ax: number, ay: number, bx: number, by: number, x: number, y: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  if (len2 < 1e-9) return Math.hypot(x - ax, y - ay);
  let t = ((x - ax) * dx + (y - ay) * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(x - (ax + dx * t), y - (ay + dy * t));
}

/** 这一笔离 (x,y) 最近有多远。 */
export function distanceToStroke(stroke: Stroke, x: number, y: number): number {
  const pts = stroke.points;
  if (pts.length === 0) return Number.POSITIVE_INFINITY;
  if (pts.length === 1) return Math.hypot(x - pts[0].x, y - pts[0].y);
  let best = Number.POSITIVE_INFINITY;
  for (let i = 1; i < pts.length; i++) {
    const d = segDistance(pts[i - 1].x, pts[i - 1].y, pts[i].x, pts[i].y, x, y);
    if (d < best) best = d;
    if (best <= 0) break;
  }
  return best;
}

/**
 * 点 (x,y) 落在哪一笔上：从最上面一笔往下找，先命中就返回。
 * 容差按笔宽的一半再加几个点——粗的荧光笔本来就一眼看出是它，细笔也不用「正中才算」。
 */
export function strokeAt(strokes: Stroke[], x: number, y: number, pad = 4): Stroke | null {
  for (let i = strokes.length - 1; i >= 0; i--) {
    const stroke = strokes[i];
    const tol = Math.max(pad, stroke.width / 2 + pad);
    if (distanceToStroke(stroke, x, y) <= tol) return stroke;
  }
  return null;
}
