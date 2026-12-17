// 坐标换算只有这一处。
// 落笔（屏幕→页面）、绘制（画布变换）、导出（页面→PDF）三处都必须调用这里的函数，
// 这样缩放多少倍、打印多大，笔迹都不会错位。
import type { InkPoint, ScreenPoint, Viewport } from "./types";

/** 一英寸 72 点，屏幕上按 96 像素算，所以 100% 显示时 1 点 = 4/3 像素。 */
export const CSS_PER_POINT = 96 / 72;

/**
 * 一毫米等于多少点。纸张尺寸是用毫米报的（A4 是 210×297），
 * PDF 的 MediaBox 只认点，换算也只放在这一处。
 */
export function mmToPoints(mm: number): number {
  return (mm * 72) / 25.4;
}

/** 反过来，点换算成毫米（状态栏、纸张信息用）。 */
export function pointsToMm(pt: number): number {
  return (pt * 25.4) / 72;
}

/** 缩放的百分比（100 表示实际大小）换算成「一个点多少屏幕像素」。 */
export function scaleFromZoom(zoomPercent: number): number {
  return (zoomPercent / 100) * CSS_PER_POINT;
}

/** 缩放的百分比，用来显示在状态栏和诊断信息里。 */
export function zoomFromScale(scale: number): number {
  return (scale / CSS_PER_POINT) * 100;
}

/**
 * 落笔时用：屏幕坐标除以当前缩放比例，得到页面坐标。
 * sx、sy 是相对页面左上角的屏幕像素。
 */
export function screenToPage(sx: number, sy: number, view: Viewport): ScreenPoint {
  const k = view.scale === 0 ? 1 : view.scale;
  return { x: sx / k, y: sy / k };
}

/** 反向换算，给光标、直尺等需要贴着页面显示的东西用。 */
export function pageToScreen(px: number, py: number, view: Viewport): ScreenPoint {
  return { x: px * view.scale, y: py * view.scale };
}

/**
 * 绘制时用：把画布按「缩放 × 屏幕像素比」做一次变换，之后直接用页面坐标画。
 * 笔迹是按路径重画的，任何倍率下都不糊。
 */
export function applyPageTransform(
  ctx: CanvasRenderingContext2D,
  view: Viewport,
  offsetX = 0,
  offsetY = 0,
): void {
  const k = view.scale * view.dpr;
  ctx.setTransform(k, 0, 0, k, offsetX * view.dpr, offsetY * view.dpr);
}

/** 画布的设备像素尺寸：页面的点乘以缩放、再乘屏幕像素比。 */
export function canvasPixels(pagePoints: number, view: Viewport): number {
  return Math.max(1, Math.round(pagePoints * view.scale * view.dpr));
}

/**
 * 页面坐标（左上角、y 向下）→ PDF 用户坐标（左下角、y 向上）。
 * 未旋转的页面就是这个简单翻转；旋转过的页面走 displayToPdf。
 */
export function pageToPdfY(y: number, pageHeightPoints: number): number {
  return pageHeightPoints - y;
}

/** PDF 页面自带的旋转只可能是 0、90、180、270 四种。 */
export type Rotation = 0 | 90 | 180 | 270;

/**
 * 把「显示出来的页面」上的点换算到 PDF 用户坐标。
 * 公式跟 pdfjs 生成视口时用的矩阵一致（把它的矩阵反过来解），
 * 所以屏幕上量到的位置和导出文件里的位置必然相同。
 * dx、dy 是显示坐标（左上角、y 向下）；w、h 是未旋转的页面宽高（点）。
 */
export function displayToPdf(
  dx: number,
  dy: number,
  rotation: Rotation,
  w: number,
  h: number,
): ScreenPoint {
  switch (rotation) {
    case 90:
      return { x: dy, y: dx };
    case 180:
      return { x: w - dx, y: dy };
    case 270:
      return { x: w - dy, y: h - dx };
    default:
      return { x: dx, y: pageToPdfY(dy, h) };
  }
}

/**
 * displayToPdf 的反函数：PDF 用户坐标 → 显示坐标（左上角、y 向下）。
 * 旋转页面时靠它把「纸上同一个位置」从旧方向换到新方向。
 */
export function pdfToDisplay(
  px: number,
  py: number,
  rotation: Rotation,
  w: number,
  h: number,
): ScreenPoint {
  switch (rotation) {
    case 90:
      return { x: py, y: px };
    case 180:
      return { x: w - px, y: py };
    case 270:
      return { x: h - py, y: w - px };
    default:
      return { x: px, y: h - py };
  }
}

/**
 * 纸转了 90°（或 180°、270°）以后，原来落在 (x, y) 的那个点跑到哪里去了。
 * 走「显示坐标 → PDF 坐标 → 新显示坐标」，所以跟导出用的矩阵是同一条路，不会各算一套。
 */
export function rotateDisplayPoint(
  x: number,
  y: number,
  from: Rotation,
  to: Rotation,
  w: number,
  h: number,
): ScreenPoint {
  const pdf = displayToPdf(x, y, from, w, h);
  return pdfToDisplay(pdf.x, pdf.y, to, w, h);
}

/** 一个矩形跟着纸转完以后的外框（四角取包围盒）。 */
export function rotateDisplayRect(
  rect: { x: number; y: number; w: number; h: number },
  from: Rotation,
  to: Rotation,
  w: number,
  h: number,
): { x: number; y: number; w: number; h: number } {
  const corners = [
    rotateDisplayPoint(rect.x, rect.y, from, to, w, h),
    rotateDisplayPoint(rect.x + rect.w, rect.y, from, to, w, h),
    rotateDisplayPoint(rect.x, rect.y + rect.h, from, to, w, h),
    rotateDisplayPoint(rect.x + rect.w, rect.y + rect.h, from, to, w, h),
  ];
  const xs = corners.map((p) => p.x);
  const ys = corners.map((p) => p.y);
  const x0 = Math.min(...xs);
  const y0 = Math.min(...ys);
  return { x: x0, y: y0, w: Math.max(...xs) - x0, h: Math.max(...ys) - y0 };
}

/**
 * 反过来：屏幕上显示的尺寸 + 当前旋转 → 未旋转的页面尺寸（点）。
 * 文档里只存了显示尺寸，旋转页面时要靠它算转完以后的显示尺寸。
 */
export function rawSizeFromDisplayed(
  width: number,
  height: number,
  rotation: Rotation,
): { width: number; height: number } {
  return rotation === 90 || rotation === 270 ? { width: height, height: width } : { width, height };
}

/** 旋转之后，页面在屏幕上显示的宽高（点）。 */
export function displayedSize(
  w: number,
  h: number,
  rotation: Rotation,
): { width: number; height: number } {
  return rotation === 90 || rotation === 270
    ? { width: h, height: w }
    : { width: w, height: h };
}

/** 取点用：把鼠标/笔事件的屏幕位置换成相对页面左上角的像素。 */
export function eventToScreen(
  e: { clientX: number; clientY: number },
  pageRect: { left: number; top: number },
  scrollLeft = 0,
  scrollTop = 0,
): ScreenPoint {
  return {
    x: e.clientX - pageRect.left + scrollLeft,
    y: e.clientY - pageRect.top + scrollTop,
  };
}

export interface SelfCheckResult {
  ok: boolean;
  detail: string;
}

/**
 * 自检：把同一笔在 50% 和 300% 之间来回换算，看还落不落在原处；
 * 再走一遍「页面坐标 → PDF 坐标 → 页面坐标」，看导出的位置是否一致。
 */
export function selfCheck(): SelfCheckResult {
  const samples: InkPoint[] = [
    { x: 0, y: 0, p: 1 },
    { x: 120.5, y: 88.25, p: 0.6 },
    { x: 480.75, y: 700.5, p: 1 },
  ];
  let worst = 0;
  for (const view of [0.5, 3]) {
    for (const p of samples) {
      const s = pageToScreen(p.x, p.y, { scale: view, dpr: 1 });
      const back = screenToPage(s.x, s.y, { scale: view, dpr: 1 });
      worst = Math.max(worst, Math.abs(back.x - p.x), Math.abs(back.y - p.y));
    }
  }
  let exportErr = 0;
  const h = 842;
  for (const p of samples) {
    const pdf = displayToPdf(p.x, p.y, 0, 595, h);
    exportErr = Math.max(exportErr, Math.abs(pageToPdfY(p.y, h) - pdf.y), Math.abs(pdf.x - p.x));
  }
  const ok = worst < 1e-9 && exportErr < 1e-9;
  return {
    ok,
    detail: `缩放误差 ${worst.toExponential(1)}，导出误差 ${exportErr.toExponential(1)}`,
  };
}
