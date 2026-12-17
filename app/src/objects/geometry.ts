// 批注的几何：字体名单、折线顶点、云线的鳞片、旋转后图片的外框。
// 屏幕（objects/render.ts）和导出（pdf/exportShapes.ts）都从这一份取点，
// 所以同一个形状在屏幕上和在纸上不会长得不一样。
import type { FontFamily, ImageObj, Point, Rect, ShapeKind, ShapeObj } from "./types";

/** 三种中文字体。label 是界面上显示的字；文件在 pdf/fonts.ts 里找。 */
export const FONT_FAMILIES: { id: FontFamily; label: string }[] = [
  { id: "hei", label: "黑体" },
  { id: "song", label: "宋体" },
  { id: "kai", label: "楷体" },
];

/** 屏幕上用哪几个字体族。宋体、楷体在没装的机器上会退到后面的兜底。 */
export function fontStack(family?: string): string {
  if (family === "song") return `"SimSun", "STSong", "Songti SC", "Microsoft YaHei", serif`;
  if (family === "kai") return `"KaiTi", "STKaiti", "Kaiti SC", "Microsoft YaHei", serif`;
  return `"Microsoft YaHei", "SimHei", "PingFang SC", sans-serif`;
}

export function fontLabel(family?: string): string {
  return FONT_FAMILIES.find((f) => f.id === family)?.label ?? "黑体";
}

/** 透明度，缺省当全不透明。 */
export function alphaOf(obj: { opacity?: number }): number {
  const v = typeof obj.opacity === "number" ? obj.opacity : 1;
  return Math.min(1, Math.max(0.05, v));
}

/** 新建折线时的默认折法（相对外框的 0~1 坐标）。 */
export const POLYLINE_POINTS: Point[] = [
  { x: 0, y: 1 },
  { x: 0.35, y: 0 },
  { x: 0.65, y: 1 },
  { x: 1, y: 0.1 },
];

/** 新建多边形时的默认顶点（相对外框的 0~1 坐标）。 */
export const POLYGON_POINTS: Point[] = [
  { x: 0, y: 1 },
  { x: 0.5, y: 0 },
  { x: 1, y: 0.55 },
  { x: 0.55, y: 1 },
];

/** 需要自己定顶点的形状：它们的 points 由用户画出来，不是固定的图样。 */
export function usesPoints(shape: string): boolean {
  return shape === "polyline" || shape === "polygon";
}

/** 形状的中文名，铅笔盒和参数浮层用。 */
export const SHAPE_LABELS: { id: ShapeKind; label: string }[] = [
  { id: "rect", label: "矩形" },
  { id: "ellipse", label: "椭圆" },
  { id: "line", label: "线段" },
  { id: "arrow", label: "箭头" },
  { id: "polyline", label: "折线" },
  { id: "polygon", label: "多边形" },
  { id: "cloud", label: "云线" },
];

export function shapeLabel(shape?: string): string {
  return SHAPE_LABELS.find((s) => s.id === shape)?.label ?? "矩形";
}

/** 折线 / 多边形的直线路径。 */
export function linePathD(points: Point[], closed = false): string {
  if (points.length === 0) return "";
  const body = points.map((p, i) => `${i === 0 ? "M" : "L"} ${p.x.toFixed(2)} ${p.y.toFixed(2)}`).join(" ");
  return closed ? `${body} Z` : body;
}

/** 折线的绝对顶点（页面点）。 */
export function shapePoints(obj: ShapeObj): Point[] {
  const pts = obj.points && obj.points.length >= 2 ? obj.points : POLYLINE_POINTS;
  return pts.map((p) => ({ x: obj.x + p.x * obj.w, y: obj.y + p.y * obj.h }));
}

/**
 * 线段 / 箭头的两个端点（页面点），**有方向**：a 是画的时候按下的那一点，b 是松手的那一点。
 * 两个端点存在 points 里（0~1 相对坐标），所以斜着、竖着、横着都成立，
 * 不会像以前那样一律从外框左上角连到右下角。
 */
export function lineEnds(obj: ShapeObj): [Point, Point] {
  const pts = obj.points;
  if (pts && pts.length >= 2) {
    return [
      { x: obj.x + pts[0].x * obj.w, y: obj.y + pts[0].y * obj.h },
      { x: obj.x + pts[1].x * obj.w, y: obj.y + pts[1].y * obj.h },
    ];
  }
  // 第七轮以前存下来的老对象没有 points：还是按外框左上 → 右下画。
  return [
    { x: obj.x, y: obj.y },
    { x: obj.x + obj.w, y: obj.y + obj.h },
  ];
}

/** 沿矩形周长走一圈，t 在 0~1 之间（左上角起，顺时针）。 */
function perimeterPoint(r: Rect, t: number): Point {
  const w = Math.max(1, r.w);
  const h = Math.max(1, r.h);
  const total = 2 * (w + h);
  let d = ((t % 1) + 1) % 1;
  d *= total;
  if (d < w) return { x: r.x + d, y: r.y };
  d -= w;
  if (d < h) return { x: r.x + w, y: r.y + d };
  d -= h;
  if (d < w) return { x: r.x + w - d, y: r.y + h };
  d -= w;
  return { x: r.x, y: r.y + h - d };
}

/**
 * 云线：沿外框一圈做出一串向外鼓的鳞片，返回闭合路径上的采样点。
 * 屏幕和导出都用这一串点连线，所以两边形状一致（不是一边弧一边折线）。
 */
export function cloudPoints(r: Rect, bump = 24): Point[] {
  const perimeter = 2 * (Math.max(1, r.w) + Math.max(1, r.h));
  const n = Math.max(6, Math.round(perimeter / bump));
  const per = 4; // 每个鳞片用 4 段小直线拟合，远看就是鼓起来的一瓣
  const out: Point[] = [];
  for (let i = 0; i < n; i++) {
    const p0 = perimeterPoint(r, i / n);
    const p1 = perimeterPoint(r, (i + 1) / n);
    const dx = p1.x - p0.x;
    const dy = p1.y - p0.y;
    const len = Math.hypot(dx, dy) || 1;
    // 顺时针走时把方向转 90 度得到朝外的法线（屏幕 y 向下）。
    const nx = dy / len;
    const ny = -dx / len;
    const amp = Math.min(10, Math.max(3, len / 2.4));
    for (let k = 0; k < per; k++) {
      const s = k / per;
      const bulge = Math.sin(Math.PI * s) * amp;
      out.push({ x: p0.x + dx * s + nx * bulge, y: p0.y + dy * s + ny * bulge });
    }
  }
  return out;
}

/** 箭头头部样式（插29）：尖角 V / 实心三角 / 细长 V。默认 v，读坏了也退回 v。 */
export type ArrowHeadStyle = "v" | "solid" | "slim";

export function isArrowHeadStyle(v: unknown): v is ArrowHeadStyle {
  return v === "v" || v === "solid" || v === "slim";
}

export interface ArrowHeadGeo {
  style: ArrowHeadStyle;
  /** 尖端（松手那一点 T），三档都落在这里。 */
  tip: Point;
  /** 两翼远端。 */
  barbs: [Point, Point];
  /** 折线顶点 V（v/slim：斜接外尖正好落在 tip）；solid 时等于 tip。 */
  vertex: Point;
  /** 杆画到哪里结束（v/slim = V；solid = 底边中心再朝尖方向多伸 0.5w）。 */
  shaftEnd: Point;
  /** 半张角（弧度）、翼长（点）。 */
  alpha: number;
  b: number;
}

/**
 * 箭头头部几何（屏幕 objects/shape.ts 与导出 pdf/exportShapes.ts 共用这一份）。
 * T = 终点 p1，θ = 方向角，w = max(0.5, width)。
 *  α=0.42, b=max(8, 3.4w)   → v / solid
 *  α=0.34, b=max(10, 4.5w)  → slim
 * v/slim 的折线顶点内收 m=(w/2)/sinα：两条翼连成一条折线做 miter 斜接，外尖正好落到 T（以前三条独立线平头收尾 ⇒ 顶点被截平）。
 * solid 的杆先画到底边中心，再朝尖方向伸 0.5w 藏进三角里，免得三角底边和杆之间有缝。
 */
export function arrowHeadGeo(p0: Point, p1: Point, width: number, style: ArrowHeadStyle): ArrowHeadGeo {
  const w = Math.max(0.5, width);
  const theta = Math.atan2(p1.y - p0.y, p1.x - p0.x);
  const ux = Math.cos(theta);
  const uy = Math.sin(theta);
  const alpha = style === "slim" ? 0.34 : 0.42;
  const b = style === "slim" ? Math.max(10, 4.5 * w) : Math.max(8, 3.4 * w);
  // 两翼从折线顶点 V 出发向后张开（不是从尖端 T 出发）：V→barb 长度 = b、与轴线夹角 = α，
  // 这样 V 处的转角正好是 2α，miter 斜接外尖才会正好落到 T 上。
  const wingFrom = (o: Point, a: number): Point => ({
    x: o.x - b * Math.cos(theta + a),
    y: o.y - b * Math.sin(theta + a),
  });
  if (style === "solid") {
    // 实心三角：尖在 T，两翼从 T 向后张开。
    const barbs: [Point, Point] = [wingFrom(p1, -alpha), wingFrom(p1, alpha)];
    const base = { x: p1.x - b * Math.cos(alpha) * ux, y: p1.y - b * Math.cos(alpha) * uy };
    return {
      style,
      tip: { x: p1.x, y: p1.y },
      barbs,
      vertex: { x: p1.x, y: p1.y },
      shaftEnd: { x: base.x + 0.5 * w * ux, y: base.y + 0.5 * w * uy },
      alpha,
      b,
    };
  }
  const m = w / 2 / Math.sin(alpha);
  const vertex = { x: p1.x - m * ux, y: p1.y - m * uy };
  const barbs: [Point, Point] = [wingFrom(vertex, -alpha), wingFrom(vertex, alpha)];
  return {
    style,
    tip: { x: p1.x, y: p1.y },
    barbs,
    vertex,
    shaftEnd: vertex,
    alpha,
    b,
  };
}

/** 转过角度的图片，转完以后的轴对齐外框（选中框、命中判断、导出锚点都用它）。 */
export function imageFrame(obj: ImageObj): Rect {
  const deg = (((obj.rotation ?? 0) % 360) + 360) % 360;
  if (deg === 0) return { x: obj.x, y: obj.y, w: obj.w, h: obj.h };
  const rad = (deg * Math.PI) / 180;
  const c = Math.abs(Math.cos(rad));
  const s = Math.abs(Math.sin(rad));
  const w = obj.w * c + obj.h * s;
  const h = obj.w * s + obj.h * c;
  return { x: obj.x + obj.w / 2 - w / 2, y: obj.y + obj.h / 2 - h / 2, w, h };
}
