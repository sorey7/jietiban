// 套索（S37）的几何：手画的一条闭合折线 vs 一条笔迹。
//
// 用户 2026-11-19 定义（照做，别发挥）：「用笔尖选中一块不规则图形，把该图形触碰到的
// **所有笔迹**都选中」⇒ **碰到就算**，不要求完全包含。
// 所以判定只能是「线段相交 / 点在多边形内」，**不能**用包围盒包含 ——
// 包围盒会把「只被圈碰到一部分」的笔整条漏掉（尺子 s37-lasso.mjs 的反向验证就是
// 把它换回包围盒包含，判据 ① 必须从 5 变成 3 变红）。
//
// 这里全是纯函数，不引用 React、不碰 store，可以脱离界面单独算。
import type { Stroke } from "./types";

export interface LassoPt {
  x: number;
  y: number;
}

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** 三个点的叉积符号（>0 左侧，<0 右侧，=0 共线）。 */
function orient(ax: number, ay: number, bx: number, by: number, cx: number, cy: number): number {
  return (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
}

/** 点 p 到线段 ab 的距离（页面坐标）。 */
export function distToSeg(p: LassoPt, a: LassoPt, b: LassoPt): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  if (len2 < 1e-12) return Math.hypot(p.x - a.x, p.y - a.y);
  let t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(p.x - (a.x + dx * t), p.y - (a.y + dy * t));
}

/** 两条线段是不是真的相交（含共线重叠、端点正好落在对方身上的情形）。 */
export function segsCross(a: LassoPt, b: LassoPt, c: LassoPt, d: LassoPt): boolean {
  const o1 = orient(a.x, a.y, b.x, b.y, c.x, c.y);
  const o2 = orient(a.x, a.y, b.x, b.y, d.x, d.y);
  const o3 = orient(c.x, c.y, d.x, d.y, a.x, a.y);
  const o4 = orient(c.x, c.y, d.x, d.y, b.x, b.y);
  // 严格跨立
  if (o1 * o2 < 0 && o3 * o4 < 0) return true;
  // 共线/端点贴住：看成「距离为 0」，和上面等价，但不会因为浮点符号漏判。
  const eps = 1e-9;
  if (Math.abs(o1) <= eps && distToSeg(c, a, b) <= eps) return true;
  if (Math.abs(o2) <= eps && distToSeg(d, a, b) <= eps) return true;
  if (Math.abs(o3) <= eps && distToSeg(a, c, d) <= eps) return true;
  if (Math.abs(o4) <= eps && distToSeg(b, c, d) <= eps) return true;
  return false;
}

/** 点是不是在这个多边形里（偶奇规则，自交的手画圈也适用）。 */
export function pointInPoly(p: LassoPt, poly: LassoPt[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const yi = poly[i].y;
    const yj = poly[j].y;
    if (yi > p.y !== yj > p.y) {
      const x = ((poly[j].x - poly[i].x) * (p.y - yi)) / (yj - yi) + poly[i].x;
      if (p.x < x) inside = !inside;
    }
  }
  return inside;
}

/** 多边形的外接框。 */
export function polyBox(poly: LassoPt[]): Box {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const p of poly) {
    if (p.x < x0) x0 = p.x;
    if (p.y < y0) y0 = p.y;
    if (p.x > x1) x1 = p.x;
    if (p.y > y1) y1 = p.y;
  }
  if (!Number.isFinite(x0)) return { x: 0, y: 0, w: 0, h: 0 };
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/** 一条笔迹的外接框（只看取样点，不重跑采样）。 */
export function strokeBox(stroke: Stroke): Box {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const p of stroke.points) {
    if (p.x < x0) x0 = p.x;
    if (p.y < y0) y0 = p.y;
    if (p.x > x1) x1 = p.x;
    if (p.y > y1) y1 = p.y;
  }
  if (!Number.isFinite(x0)) return { x: 0, y: 0, w: 0, h: 0 };
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/** 一组笔迹合起来的外接框；空数组返回 null。 */
export function boxOfStrokes(strokes: Stroke[]): Box | null {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const s of strokes) {
    for (const p of s.points) {
      if (p.x < x0) x0 = p.x;
      if (p.y < y0) y0 = p.y;
      if (p.x > x1) x1 = p.x;
      if (p.y > y1) y1 = p.y;
    }
  }
  if (!Number.isFinite(x0)) return null;
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

function boxOverlap(a: Box, b: Box, pad: number): boolean {
  return a.x - pad <= b.x + b.w + pad && a.x + a.w + pad >= b.x - pad && a.y - pad <= b.y + b.h + pad && a.y + a.h + pad >= b.y - pad;
}

/**
 * 套索圈**形状**（插21）：一个对象的矩形框被这条圈碰到了没有。
 *
 * 口径和笔迹一样是「碰到就算」——用户 11-22 定的分工条是「套索只管笔迹」，
 * 12-10 他改口要「套索也圈形状」，但「碰到就算」这个口径没变：
 *   ① 圈的某个顶点落在框里（圈的某一小段扫过框）
 *   ② 框的某个角落在圈里（圈把框箍住一部分）
 *   ③ 圈边与框边真的相交（圈的顶点都在框外、框角也都在圈外，但两条线交叉）
 * 任一成立即算碰到。pad 是容差（形状描边宽度的一半，笔尖贴着边角蹭过去也算）。
 *
 * 只判矩形框，不判圆的弧线——形状本来就是「按外框拿」的（`boundsOf`），
 * 和 `store/objects.ts` 的 `hitObject` 一个口径，免得两处命中范围不一样。
 */
export function boxTouchedByPoly(box: Box, poly: LassoPt[], pad = 2): boolean {
  if (poly.length < 3) return false;
  if (box.w <= 0 && box.h <= 0) return false;
  if (!boxOverlap(box, polyBox(poly), pad + 1)) return false;
  // ① 圈的顶点落在框里
  const x0 = box.x - pad;
  const y0 = box.y - pad;
  const x1 = box.x + box.w + pad;
  const y1 = box.y + box.h + pad;
  for (const p of poly) {
    if (p.x >= x0 && p.x <= x1 && p.y >= y0 && p.y <= y1) return true;
  }
  // ② 框的四角落在圈里
  const corners: LassoPt[] = [
    { x: box.x, y: box.y },
    { x: box.x + box.w, y: box.y },
    { x: box.x, y: box.y + box.h },
    { x: box.x + box.w, y: box.y + box.h },
  ];
  for (const c of corners) {
    if (pointInPoly(c, poly)) return true;
  }
  // ③ 圈边与框边相交（框按容差放宽，斜着穿过去也算）
  const edges: [LassoPt, LassoPt][] = [
    [{ x: x0, y: y0 }, { x: x1, y: y0 }],
    [{ x: x1, y: y0 }, { x: x1, y: y1 }],
    [{ x: x1, y: y1 }, { x: x0, y: y1 }],
    [{ x: x0, y: y1 }, { x: x0, y: y0 }],
  ];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    for (const [c, d] of edges) {
      if (segsCross(a, b, c, d)) return true;
    }
  }
  return false;
}

/**
 * 这条笔迹被套索碰到了没有。pad 给一点容差（笔迹有自己的粗细，
 * 荧光笔那么宽，笔尖贴着边缘划过去也算碰到），默认按笔宽的一半。
 */
export function strokeTouched(stroke: Stroke, poly: LassoPt[], pad = stroke.width / 2): boolean {
  const pts = stroke.points;
  if (pts.length === 0 || poly.length < 3) return false;
  const sb = strokeBox(stroke);
  if (!boxOverlap(sb, polyBox(poly), pad + 1)) return false;
  // ① 任何一个取样点在圈里（长笔迹被圈住中间一段，两头都在圈外，也能抓到）
  for (const p of pts) {
    if (pointInPoly(p, poly)) return true;
  }
  // ② 笔迹的线段与圈的边相交（「圈碰到一点」）
  for (let i = 1; i < pts.length; i++) {
    for (let j = 0; j < poly.length; j++) {
      const a = pts[i - 1];
      const b = pts[i];
      const c = poly[j];
      const d = poly[(j + 1) % poly.length];
      if (segsCross(a, b, c, d)) return true;
    }
  }
  // ③ 容差：圈的顶点贴在笔迹上（细笔画时点对点的距离比线段交点更稳）
  if (pad > 0) {
    for (let i = 1; i < pts.length; i++) {
      for (const v of poly) {
        if (distToSeg(v, pts[i - 1], pts[i]) <= pad) return true;
      }
    }
    // ④ 反过来：笔迹的取样点贴在圈的边上（笔迹比圈小、整条贴着圈边滑过去）
    for (const p of pts) {
      for (let j = 0; j < poly.length; j++) {
        if (distToSeg(p, poly[j], poly[(j + 1) % poly.length]) <= pad) return true;
      }
    }
  }
  return false;
}

/** 圈一下，返回所有被碰到的笔迹的 id（顺序按页上的先后，不改动数组）。 */
export function lassoSelect(strokes: Stroke[], poly: LassoPt[]): string[] {
  const out: string[] = [];
  for (const s of strokes) {
    if (strokeTouched(s, poly)) out.push(s.id);
  }
  return out;
}

/** 整体平移（页面坐标）。 */
export function translateStroke(stroke: Stroke, dx: number, dy: number): Stroke {
  return {
    ...stroke,
    points: stroke.points.map((p) => ({ ...p, x: p.x + dx, y: p.y + dy })),
  };
}

/**
 * 整体缩放：以 (ax, ay) 为锚点放大 k 倍。
 * **线宽跟着 ×k**（用户说的「整体放大缩小」，缩小的笔记不该还是原来的粗细）。
 */
export function scaleStroke(stroke: Stroke, k: number, ax: number, ay: number): Stroke {
  return {
    ...stroke,
    width: stroke.width * k,
    points: stroke.points.map((p) => ({ ...p, x: ax + (p.x - ax) * k, y: ay + (p.y - ay) * k })),
  };
}
