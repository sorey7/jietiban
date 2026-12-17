// 已提交笔迹的离屏缓存（S8 渲染分层）。
// 一块和墨迹层同设备像素尺寸的画布，按当前缩放档 / 屏幕像素比 / 反色状态画好，
// 每帧只把它整张贴上去，不再逐笔重做贝塞尔拟合。
// 只有「笔迹变了 / 缩放变了 / 反色变了 / 落墨设置变了」才重画；
// 抬笔追加的那一笔走增量，只补画新的一笔，不整块重来。
import { applyPageTransform } from "./coords";
import { drawStroke, type InkStyle } from "./stroke";
import type { Stroke, Viewport } from "./types";

/** 画进缓存时要考虑的东西（都来自渲染选项，变了就得重画）。 */
export interface CachePaint {
  style: InkStyle;
  invert: boolean;
  dim: boolean;
  /** 这一页现有的批注对象个数：叠在下面那层的内容变了，缓存也别接着用。 */
  objectCount: number;
}

/**
 * 缓存诊断计数（方案 A，2026-12-01）。只读，不影响任何绘制行为：
 * - rebuilds：整块重画次数
 * - appends：只补烘新笔的次数
 * - defers：长度与缓存都没变、只有「最后一笔被换掉」（拉直）的次数
 */
export const cacheStats = { rebuilds: 0, appends: 0, defers: 0 };

/** 判据开跑前归零，跑完读 cacheStats。 */
export function resetCacheStats(): void {
  cacheStats.rebuilds = 0;
  cacheStats.appends = 0;
  cacheStats.defers = 0;
}

function styleKey(s: InkStyle): string {
  return [
    s.pressure ? 1 : 0,
    s.pressureWeight,
    s.smoothing,
    s.highlighterOpacity,
    s.highlighterFlat ? 1 : 0,
  ].join(",");
}

export class StrokeCache {
  private canvas: HTMLCanvasElement | null = null;
  private ctx: CanvasRenderingContext2D | null = null;
  /** 建缓存时用的输入，任何一项变了就整块重来。 */
  private key = "";
  /** 建缓存时那份笔迹数组，用来判断这次是不是「只在尾巴上追加」。 */
  private arr: Stroke[] | null = null;
  private n = 0;
  /** 重建次数与增量次数，诊断用（量的时候看有没有真的省掉重画）。 */
  rebuilds = 0;
  appends = 0;
  private blocked = false;

  /**
   * 荧光笔「透出底层文字」用的是正片叠底。它和批注对象本来叠在同一块画布上，
   * 先合进缓存再贴出去就变成了普通叠加，压在高亮/图形上的颜色会有细微差别。
   * 这种页（这一页有荧光笔笔迹 + 有批注对象）干脆不用缓存，走原来的整页重画：
   * 宁可慢一点，也不让画面变样。
   */
  private checkBlocked(strokes: Stroke[], opt: CachePaint): boolean {
    if (opt.objectCount === 0) return false;
    if (!opt.style.highlighterFlat) return false;
    return strokes.some((s) => s.tool === "highlighter");
  }

  /**
   * 拿这块缓存。返回 null 表示这一页不能用缓存（或被浏览器拒了 2d 上下文），
   * 调用方照老样子逐笔重画即可。
   *
   * 方案 A（2026-12-01）：缓存**永远只烘到倒数第二笔**，最后一笔由 renderInk 每帧单独画。
   * 这样「抬笔 0.6 s 后的自动拉直换掉最后一笔」时缓存一动不用动，不用整块重画 800 笔。
   */
  get(
    strokes: Stroke[],
    view: Viewport,
    opt: CachePaint,
    devW: number,
    devH: number,
  ): HTMLCanvasElement | null {
    if (!this.canvas) {
      this.canvas = document.createElement("canvas");
      this.ctx = this.canvas.getContext("2d");
      if (!this.ctx) return null;
    }
    const canvas = this.canvas;
    if (canvas.width !== devW || canvas.height !== devH) {
      // 改尺寸会清空内容，尺寸本身就是缓存的一部分。
      canvas.width = devW;
      canvas.height = devH;
      this.key = "";
      this.arr = null;
      this.n = 0;
    }
    const key = [
      devW,
      devH,
      view.scale,
      view.dpr,
      opt.invert ? "i" : "n",
      opt.dim ? "d" : "n",
      opt.objectCount,
      styleKey(opt.style),
    ].join("|");
    /** 缓存该烘到第几笔：留最后一笔在外面单独画。 */
    const targetN = Math.max(0, strokes.length - 1);
    if (key !== this.key) {
      this.key = key;
      this.blocked = this.checkBlocked(strokes, opt);
      if (this.blocked) {
        this.arr = null;
        this.n = 0;
        return null;
      }
      this.redrawAll(strokes, targetN, view, opt);
      return canvas;
    }
    if (this.blocked) return null;
    if (strokes !== this.arr || targetN !== this.n) {
      if (!this.appendNew(strokes, targetN, view, opt)) this.redrawAll(strokes, targetN, view, opt);
    }
    return canvas;
  }

  /** 立刻把缓存内容作废（页面滚出视野、换文档时用，顺便把那块画布尺寸清零好回收）。 */
  clear(): void {
    this.key = "";
    this.arr = null;
    this.n = 0;
    this.blocked = false;
    if (this.canvas) {
      this.canvas.width = 0;
      this.canvas.height = 0;
    }
  }

  private redrawAll(strokes: Stroke[], targetN: number, view: Viewport, opt: CachePaint): void {
    const { ctx, canvas } = this;
    if (!ctx || !canvas) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    applyPageTransform(ctx, view);
    if (opt.dim) ctx.globalAlpha = 0.45;
    for (let i = 0; i < targetN && i < strokes.length; i++) drawStroke(ctx, strokes[i], opt.style, opt.invert);
    ctx.globalAlpha = 1;
    this.arr = strokes;
    this.n = targetN;
    this.rebuilds++;
    cacheStats.rebuilds++;
  }

  /**
   * 前缀是否还是同一批对象引用。
   * 方案 A 要求**逐个比**：只查首尾的话，中间某一笔被拉直换掉时首尾都没变，
   * 会被误判成「可以增量」⇒ 画面上留着旧的那一笔（U3 就是锁这条）。
   * 800 次引用比较 ≈ 0.01 ms，可以忽略。
   */
  private samePrefix(strokes: Stroke[]): boolean {
    const arr = this.arr;
    if (!arr) return false;
    if (arr.length < this.n) return false;
    for (let i = 0; i < this.n; i++) {
      if (arr[i] !== strokes[i]) return false;
    }
    return true;
  }

  /**
   * 只在尾巴上多了一笔的情形：把新笔补画进缓存。
   * 前缀必须还是同一批对象引用（橡皮把一笔切成两段时会判否，走整块重画）。
   * targetN 比缓存少（撤销、清空本页）一律判否。
   */
  private appendNew(strokes: Stroke[], targetN: number, view: Viewport, opt: CachePaint): boolean {
    const { ctx, canvas } = this;
    if (!ctx || !canvas || !this.arr) return false;
    if (targetN < this.n) return false;
    if (targetN === this.n) {
      // 长度没变、缓存该烘的笔数也没变：只可能是「最后一笔被换掉」（自动拉直换成了新对象）。
      // 缓存不用动，只把数组引用记成新的，最后一笔由 renderInk 单独画。
      if (!this.samePrefix(strokes)) return false;
      if (strokes.length > 0 && this.arr[this.arr.length - 1] !== strokes[strokes.length - 1]) {
        cacheStats.defers++;
      }
      this.arr = strokes;
      return true;
    }
    if (!this.samePrefix(strokes)) return false;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    applyPageTransform(ctx, view);
    if (opt.dim) ctx.globalAlpha = 0.45;
    for (let i = this.n; i < targetN; i++) drawStroke(ctx, strokes[i], opt.style, opt.invert);
    ctx.globalAlpha = 1;
    this.arr = strokes;
    this.n = targetN;
    this.appends++;
    cacheStats.appends++;
    return true;
  }
}
