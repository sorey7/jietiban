// 画批注对象时用到的几个小几何工具：把拖出来的两点变外框、直线吸角度、
// 把一串页面点变「外框 + 0~1 相对坐标」。放在 objects/ 里，和形状的定义挨着。
import type { Point, Rect } from "./types";

/**
 * 多边形：离第一个顶点这么近就算「点回起点」，闭合。
 * 14 点是屏幕上看得见的一段距离（100% 缩放时约 19 像素），
 * 光标进到这个范围里，首点会放大并变色（见 ObjectLayer 的橡皮筋预览）。
 */
export const CLOSE_RADIUS = 14;

/** 只点了一下、没拖动：线段按这个长度起一条水平的（不再生成 140×90 的默认框）。 */
export const CLICK_LINE_LENGTH = 140;

export function normalize(a: Point, b: Point): Rect {
  return {
    x: Math.min(a.x, b.x),
    y: Math.min(a.y, b.y),
    w: Math.abs(b.x - a.x),
    h: Math.abs(b.y - a.y),
  };
}

/** 直线按住 Shift 吸到 15 度一格。 */
export function snapAngle(start: Point, end: Point): Point {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const len = Math.hypot(dx, dy);
  if (len < 0.5) return end;
  const step = Math.PI / 12;
  const angle = Math.round(Math.atan2(dy, dx) / step) * step;
  return { x: start.x + Math.cos(angle) * len, y: start.y + Math.sin(angle) * len };
}

/** 一串页面点 -> 外框 + 0~1 相对坐标（曲线、多边形都这么存）。 */
export function boxAndRelative(points: Point[]): { box: Rect; rel: Point[] } {
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  const w = Math.max(6, Math.max(...xs) - x);
  const h = Math.max(6, Math.max(...ys) - y);
  return {
    box: { x, y, w, h },
    rel: points.map((p) => ({ x: (p.x - x) / w, y: (p.y - y) / h })),
  };
}
