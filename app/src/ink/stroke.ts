// 一笔的形状：取点、平滑、算粗细。纯计算，不碰 React，也不碰画布以外的浏览器接口。
import { clamp } from "./geometry";
import { bezierAt } from "./fitcurve";
import { fitCurveStable } from "./fitstable";
import { invertHex } from "./invert";
import { shapeChisel, nibCap } from "./nib";
import { fillOutline } from "./outline";
import { shapeCalligraphy, tipWidth } from "./tip";
import { lineOf, styleRuns } from "./linestyle";
import type { InkPoint, Stroke } from "./types";

/** 影响落墨观感的设置项，由设置面板传进来。 */
export interface InkStyle {
  pressure: boolean; // 压感开关
  pressureWeight: number; // 压感轻重：轻 0.55、标准 1、重 1.8
  smoothing: number; // 笔画平滑 0~100
  highlighterOpacity: number; // 荧光笔透明度 0.1~0.6
  highlighterFlat: boolean; // 荧光笔是否「透出底层文字」
}

export const DEFAULT_INK_STYLE: InkStyle = {
  pressure: true,
  pressureWeight: 1,
  smoothing: 60,
  highlighterOpacity: 0.35,
  highlighterFlat: true,
};

/**
 * 一个点画多粗：荧光笔不随压感变；钢笔按笔尖方式算（见 ink/tip.ts）。
 * 关掉「压感」设置时所有笔画一律等宽，这条照旧。
 */
export function widthAt(stroke: Stroke, pressure: number, style: InkStyle): number {
  if (stroke.tool === "highlighter" || !style.pressure) return stroke.width;
  return tipWidth(stroke, pressure, style.pressureWeight);
}

/**
 * 「笔画平滑」换算成拟合公差（页面坐标，也就是点）。
 * 滑块 0 时紧贴原始点（0.15 点），100 时放松到 1.5 点。这个映射是我们定的，
 * 原程序只把公差当参数传进来，没有在库里写死。
 */
export function fitTolerance(style: InkStyle): number {
  return 0.15 + (clamp(style.smoothing, 0, 100) / 100) * 1.35;
}

/**
 * 拟合成曲线之前先做一遍极轻的平滑。
 * 鼠标和低采样率的笔会带进 0.2~0.6 点的高频抖动，曲线拟合会把这些抖动原样跟下来，
 * 一加新点，已经画出来的那截就跟着跳一两点的位置，看着就是「线在抖」。
 * 强度跟着「笔画平滑」设置走，调到 0 就完全不动，画出来是原始取点。
 * 端点不参与平滑，起笔和收笔的位置不会变。
 */
function smoothPoints(points: InkPoint[], smoothing: number): InkPoint[] {
  const k = 0.5 * (clamp(smoothing, 0, 100) / 100);
  const n = points.length;
  if (n < 4 || k < 0.01) return points;
  const out = points.slice();
  for (let i = 1; i < n - 1; i++) {
    const a = points[i - 1];
    const b = points[i];
    const c = points[i + 1];
    out[i] = {
      x: b.x * (1 - 2 * k) + (a.x + c.x) * k,
      y: b.y * (1 - 2 * k) + (a.y + c.y) * k,
      p: b.p,
    };
  }
  return out;
}

/** 曲线覆盖的第 from~to 个点之间，按 t 线性插值出压力。 */
function pressureAt(points: InkPoint[], from: number, to: number, t: number): number {
  const span = to - from;
  if (span <= 0) return points[from]?.p ?? 0.5;
  const at = from + t * span;
  const i = Math.min(to, Math.max(from, Math.floor(at)));
  const j = Math.min(to, i + 1);
  const f = at - i;
  const a = points[i]?.p ?? 0.5;
  const b = points[j]?.p ?? a;
  return a + (b - a) * f;
}

/** 采样后的一小段：位置加粗细，单位都是页面坐标。 */
export interface Sample {
  x: number;
  y: number;
  w: number;
}

/**
 * 取点后拟合成三次贝塞尔再按固定步长采样，所以快速划动也不会出现折角。
 * 导出的 PDF 也走这个函数，屏幕和纸上的位置一致。
 * 拟合本身照原程序的做法（见 fitcurve.ts 和 MECHANICS.md）。
 *
 * from：只从第 from 个点开始采样（默认 0 = 整条）。活笔层用它只重算末段，
 * from 取段边界时结果与整条采样逐点相同 —— 这是「抬笔不再变一下」的前提。
 * until：只采到第 until 个点为止（默认整条）。活笔层「烘一段」时用它，
 * 免得把后面还没写满的那段也算进来。
 */
export function sampleStroke(
  stroke: Stroke,
  style: InkStyle,
  chunk?: number,
  from = 0,
  until = Number.POSITIVE_INFINITY,
): Sample[] {
  const pts = stroke.points;
  if (pts.length === 0) return [];
  const start = Math.max(0, Math.min(from, pts.length - 2));
  if (start === 0 && pts.length === 1) {
    return [{ x: pts[0].x, y: pts[0].y, w: widthAt(stroke, pts[0].p, style) }];
  }

  const sm = smoothPoints(pts, style.smoothing);
  const head: Sample =
    start === 0
      ? { x: pts[0].x, y: pts[0].y, w: widthAt(stroke, pts[0].p, style) }
      : { x: sm[start].x, y: sm[start].y, w: widthAt(stroke, sm[start].p, style) };
  const curves = fitCurveStable(sm, fitTolerance(style), chunk, start);
  const stepSize = Math.max(0.4, Math.min(0.9, stroke.width * 0.6));
  const out: Sample[] = [head];
  for (const c of curves) {
    if (c.from >= until) break;
    if (c.straight) {
      out.push({
        x: c.p1.x,
        y: c.p1.y,
        w: widthAt(stroke, pressureAt(pts, c.from, c.to, 1), style),
      });
      continue;
    }
    const approx =
      Math.hypot(c.c1.x - c.p0.x, c.c1.y - c.p0.y) +
      Math.hypot(c.c2.x - c.c1.x, c.c2.y - c.c1.y) +
      Math.hypot(c.p1.x - c.c2.x, c.p1.y - c.c2.y);
    const steps = clamp(Math.ceil(approx / stepSize), 2, 96);
    for (let s = 1; s <= steps; s++) {
      const t = s / steps;
      const q = bezierAt(c, t);
      out.push({ x: q.x, y: q.y, w: widthAt(stroke, pressureAt(pts, c.from, c.to, t), style) });
    }
  }
  // 这两个是按「整条笔迹」调形状的，只从中间开始时不能算局部（会与整条不一致）。
  // 活笔层因此对这两种笔尖不走增量，改整条重画（见 ink/liveInk.ts）。
  if (start === 0) {
    // 书法：按笔画方向调制粗细、两头收笔锋（屏幕和 PDF 都从这串点走，所以两边一致）。
    if (stroke.tip === "calligraphy" && style.pressure && stroke.tool === "pen") shapeCalligraphy(out);
    // 斜头：按笔画方向调（横向细、竖向粗），同样是改这串点，所以屏幕上什么样纸上就什么样。
    if (stroke.nib === "chisel" && stroke.tool === "pen") shapeChisel(out);
  }
  return out;
}

/**
 * 一笔的不透明度。荧光笔默认按设置里的透明度来，
 * 但铅笔盒里给某一支荧光笔单独设过透明度（<1）时，就按那一支自己的来。
 */
export function strokeAlpha(stroke: Stroke, style: InkStyle): number {
  if (stroke.tool === "highlighter") {
    const own = stroke.opacity ?? 1;
    return clamp(own < 1 ? own : style.highlighterOpacity, 0.05, 1);
  }
  return clamp(stroke.opacity ?? 1, 0.05, 1);
}

/**
 * 把一笔画到画布上。调用前画布已经用 applyPageTransform 变换过，
 * 所以这里直接用页面坐标，不需要再乘缩放。
 *
 * invert 只给屏幕用：页面反色打开时，颜色按 invert.ts 的同一套矩阵换算，
 * 否则黑笔在黑底上就看不见了。导出永远传 false，PDF 里烧进去的是原色。
 */
export function drawStroke(
  ctx: CanvasRenderingContext2D,
  stroke: Stroke,
  style: InkStyle,
  invert = false,
): void {
  const samples = sampleStroke(stroke, style);
  if (samples.length === 0) return;
  const color = invert ? invertHex(stroke.color) : stroke.color;
  ctx.save();
  ctx.globalAlpha = strokeAlpha(stroke, style);
  ctx.fillStyle = color;
  // 荧光笔「透出底层文字」：用正片叠底，压在原字上仍看得见题目。
  if (stroke.tool === "highlighter" && style.highlighterFlat) {
    ctx.globalCompositeOperation = "multiply";
  }
  // 一笔算一次轮廓、一次 fill（S22）。以前是逐段 stroke、圆头互相叠，
  // 粗细一变，拐弯处就叠出一坨；半透明的笔还在每段接缝压出深印。
  // 线型（S29）：实线还是「一次轮廓一次 fill」（styleRuns 原样返回那一段），
  // 虚线/波浪/删除线才会变成几段，各段各填一次。
  const line = lineOf(stroke.line);
  for (const run of styleRuns(samples, line)) fillOutline(ctx, run, nibCap(stroke));
  ctx.restore();
}
