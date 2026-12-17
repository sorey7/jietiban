// 把一页的笔迹和批注对象画到画布上。绘制只认页面坐标，缩放交给 applyPageTransform。
import { applyPageTransform } from "./coords";
import { drawObjects } from "../objects/render";
import type { PageObject } from "../objects/types";
import { drawStroke, type InkStyle } from "./stroke";
import type { StrokeCache } from "./strokeCache";
import type { Stroke, Viewport } from "./types";

export interface RenderOptions {
  style: InkStyle;
  /** 正在写、还没抬手的那一笔，跟着一起画出来。 */
  live?: Stroke | null;
  /** 橡皮擦除时给已有的笔迹蒙一层淡色，让老师看清正在擦什么。 */
  dim?: boolean;
  /** 页面反色：只改屏幕上的颜色，导出的 PDF 不受影响。 */
  invert?: boolean;
  /** 这一页的批注对象：高亮在笔迹下面，文字框、便签、图片、引线在笔迹上面。 */
  objects?: PageObject[];
  /** 正在用输入框编辑的对象，文字先不画，免得重影。 */
  editingId?: string | null;
  /**
   * 已提交笔迹的离屏缓存（S8）。给了就贴图，不给就照老样子逐笔重画。
   * 导出、以及「荧光笔压在批注对象上」的页走逐笔那条，保证颜色分毫不差。
   */
  cache?: StrokeCache | null;
}

/** 重画一页：先清空，再按当前缩放整体变换一次，剩下的都用页面坐标。 */
export function renderInk(
  ctx: CanvasRenderingContext2D,
  strokes: Stroke[],
  view: Viewport,
  opt: RenderOptions,
): void {
  const { canvas } = ctx;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = "source-over";
  applyPageTransform(ctx, view);
  if (opt.objects && opt.objects.length > 0) {
    drawObjects(ctx, opt.objects, { editingId: opt.editingId, invert: opt.invert === true });
  }
  // 已提交的笔迹：能进缓存就整张贴上（一块位图），否则逐笔重画。
  // 两者画的顺序一样——都在批注对象之后，活动笔之前。
  const invert = opt.invert === true;
  const baked = opt.cache
    ? opt.cache.get(
        strokes,
        view,
        { style: opt.style, invert, dim: opt.dim === true, objectCount: opt.objects?.length ?? 0 },
        canvas.width,
        canvas.height,
      )
    : null;
  if (baked) {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.drawImage(baked, 0, 0);
    applyPageTransform(ctx, view);
    // 缓存只烘到倒数第二笔（方案 A），最后一笔在这里补上。
    // 顺序与「把整页烘进缓存再贴」完全一致（对象 → 缓存 → 最后一笔 → 活笔），
    // 所以画面逐像素相同；好处是自动拉直换掉最后一笔时缓存不用整块重画。
    const last = strokes.length > 0 ? strokes[strokes.length - 1] : null;
    if (last) {
      if (opt.dim) ctx.globalAlpha = 0.45;
      drawStroke(ctx, last, opt.style, invert);
      if (opt.dim) ctx.globalAlpha = 1;
    }
  } else {
    if (opt.dim) ctx.globalAlpha = 0.45;
    for (const s of strokes) drawStroke(ctx, s, opt.style, invert);
    if (opt.dim) ctx.globalAlpha = 1;
  }
  if (opt.live && opt.live.points.length > 0) {
    drawStroke(ctx, opt.live, opt.style, invert);
  }
}

/** 页面上一共有几笔，诊断信息里要显示。 */
export function countStrokes(strokes: Stroke[] | undefined): number {
  return strokes ? strokes.length : 0;
}
