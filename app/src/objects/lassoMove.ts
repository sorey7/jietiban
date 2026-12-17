// 套索同时圈形状（插21）：批注对象按**套索的口径**整体平移 / 整体缩放。
//
// 为什么不直接复用 `ui/objectMove.ts` 的 `movedObject`：
// 那个函数是「拖某一个角手柄」的语义（nw/ne/sw/se 各自按对角钉住、还有 12 点最小尺寸），
// 套索是「以框的对角为锚点整体放大 k 倍」，两种算法的结果对不上：
// 拖 se 手柄时 nw 是钉住的，而套索缩放要所有边一起按 k 走。
// 所以这里只复用它的**字段结构**（rect 用 x/y/w/h、引线用 a/b、高亮用 rects），
// 几何一律按「线性映射」算：v' = 锚点 + (v − 锚点) × k。
//
// 全部纯函数：不引用 React、不碰 store，可以脱离界面单独验。
import { boundsOf, type PageObject, type Rect } from "./types";

/** 两个框的并集；任一为 null 就返回另一个。 */
export function unionBox(a: Rect | null, b: Rect | null): Rect | null {
  if (!a) return b;
  if (!b) return a;
  const x0 = Math.min(a.x, b.x);
  const y0 = Math.min(a.y, b.y);
  const x1 = Math.max(a.x + a.w, b.x + b.w);
  const y1 = Math.max(a.y + a.h, b.y + b.h);
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/**
 * 一组对象合起来的外接框。
 * 引线（callout）按 `boundsOf` 算出来的是「两端点 + 文字块」的并集，
 * 和屏幕上看见的选中框同一个口径。
 */
export function boxOfObjects(objs: PageObject[]): Rect | null {
  let out: Rect | null = null;
  for (const obj of objs) out = unionBox(out, boundsOf(obj));
  return out;
}

function shiftPt(p: { x: number; y: number }, dx: number, dy: number) {
  return { x: p.x + dx, y: p.y + dy };
}

/** 整体平移（页面坐标），各类对象改自己的字段。 */
export function translateObject(obj: PageObject, dx: number, dy: number): PageObject {
  if (obj.kind === "callout") {
    return { ...obj, a: shiftPt(obj.a, dx, dy), b: shiftPt(obj.b, dx, dy) };
  }
  if (obj.kind === "mark") {
    return { ...obj, rects: obj.rects.map((r) => ({ ...r, x: r.x + dx, y: r.y + dy })) };
  }
  return { ...obj, x: obj.x + dx, y: obj.y + dy };
}

/** 以 (ax, ay) 为锚点放大 k 倍：所有坐标与尺寸按同一比例走（等比，不变形）。 */
export function scaleObject(obj: PageObject, k: number, ax: number, ay: number): PageObject {
  const sx = (v: number) => ax + (v - ax) * k;
  const sy = (v: number) => ay + (v - ay) * k;
  if (obj.kind === "callout") {
    // 两端点跟着走；文字块宽度跟着放大，**字号不动**——放大了字会糊、还会撑出页面。
    // 高度是算出来的（字数 × 字号），所以气泡不会变形，只是跟着两端点搬家。
    return {
      ...obj,
      a: { x: sx(obj.a.x), y: sy(obj.a.y) },
      b: { x: sx(obj.b.x), y: sy(obj.b.y) },
      w: Math.max(8, obj.w * k),
    };
  }
  if (obj.kind === "mark") {
    return {
      ...obj,
      rects: obj.rects.map((r) => ({ ...r, x: sx(r.x), y: sy(r.y), w: Math.max(2, r.w * k), h: Math.max(2, r.h * k) })),
    };
  }
  // 其余几类都是 Rect：x/y 线性映射，w/h 同比例。
  // 折线/多边形的顶点是按外框 0~1 相对坐标存的（ShapeObj.points），所以不用重算 ——
  // 圆的 points、图片的 rotation（绕自己的中心转）都自然跟着对。
  return { ...obj, x: sx(obj.x), y: sy(obj.y), w: Math.max(4, obj.w * k), h: Math.max(4, obj.h * k) };
}
