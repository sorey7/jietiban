// 正在写的那一笔单独一层：事件一到就同步把**新增的一小段**画上去（S21）。
//
// 以前的做法：每个 pointermove 只排一次 rAF，等下一帧才把整条线从头重画一遍——
// 笔尖已经往前走了半厘米，墨还停在上一帧，用户看到的就是「墨迹跟笔尖差一段」。
// 现在这一层不进 rAF：落笔/移动的那一刻直接画，剩下的交给合成器。
//
// 三条边界：
//  1) 只画「活笔」，已提交的笔迹仍走 S8 的离屏缓存（ink/render.ts 一行没动）；
//  2) 抬手后这一层**不许马上清**——要等 ink 层把收笔的那一笔真正画出来再清，
//     否则会闪一帧空白。所以是 done() 立标记、afterPaint() 才清；
//  3) 最终样子仍由 drawStroke 决定，这一层只是过程的近似（抬手时精确重画一次）。
//
// ★ S31 改法（2026-11-20）：「近似」这两个字要划掉了。
// 用户报「每写完一笔，整条会突然变一下」（F3）。根因不是收笔参数，是**两套几何**：
// 这一层每次只拿「最近 8 个点」重新拟合，而收笔后整条重画是按 11 点一段从头分的段——
// 段边界不对齐，同一条线算出来的曲率就不一样（实测最大偏 2.36 点）。
// 现在改成：**写满一段（11 个点）就把它烘进一张离屏画布，此后不再变**，
// 每帧只重算「最后一个满段之后」的末段，起点正好落在整条拟合的段边界上。
// 于是这一层画出来的每一段，与收笔后整条重画的同一段逐点相同（同一函数、同一输入），
// 抬笔时就不会再「变一下」。荧光笔拐弯处的白缝（F11）也是这个错位造成的，一并消失。
import { applyPageTransform } from "./coords";
import { SEG } from "./fitstable";
import { invertHex } from "./invert";
import { lineOf, styleRuns } from "./linestyle";
import { nibCap } from "./nib";
import { fillOutline } from "./outline";
import { sampleStroke, strokeAlpha, type InkStyle, type Sample } from "./stroke";
import type { InkPoint, Stroke, Viewport } from "./types";

// 插38 · 笔迹预测：把末段沿当前笔速往笔尖前方多画一小截，补掉「事件到 → 下一帧呈现」这一帧的滞后。
// 只画在活笔层，绝不写进 stroke.points（不落盘、不进撤销、不影响导出）。
const PREDICT_LEAD_MS = 8; // 前瞻时长 ≈ 一帧（120Hz 屏 8.3ms）
const PREDICT_CAP_PX = 16; // 屏幕 CSS 像素封顶，防止高速甩笔时线头飞出去
const PREDICT_MIN_PX = 1.5; // 预计前伸不足 1.5 CSS px 就不预测（慢写不抖）

/** 已经画掉、且以后不会再变的那几段（离屏）。 */
interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** 采样点的包围盒（页面坐标），四周留一点余量给圆头。 */
function boxOf(samples: Sample[]): Box | null {
  if (samples.length === 0) return null;
  let x0 = Number.POSITIVE_INFINITY;
  let y0 = Number.POSITIVE_INFINITY;
  let x1 = Number.NEGATIVE_INFINITY;
  let y1 = Number.NEGATIVE_INFINITY;
  for (const s of samples) {
    const r = Math.max(0.4, s.w / 2) + 1.5;
    x0 = Math.min(x0, s.x - r);
    y0 = Math.min(y0, s.y - r);
    x1 = Math.max(x1, s.x + r);
    y1 = Math.max(y1, s.y + r);
  }
  return { x0, y0, x1, y1 };
}

function union(a: Box | null, b: Box | null): Box | null {
  if (!a) return b;
  if (!b) return a;
  return { x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1) };
}

/** 页面坐标的框换成画布设备像素（与 applyPageTransform 同一套换算）。 */
function deviceBox(box: Box, view: Viewport, w: number, h: number): Box {
  const k = view.scale * view.dpr;
  return {
    x0: Math.max(0, Math.floor(box.x0 * k) - 1),
    y0: Math.max(0, Math.floor(box.y0 * k) - 1),
    x1: Math.min(w, Math.ceil(box.x1 * k) + 1),
    y1: Math.min(h, Math.ceil(box.y1 * k) + 1),
  };
}

/** 这一笔能不能走「分段增量」：实线、且不是按整条长度调形状的那两种笔尖。 */
function canIncrement(stroke: Stroke): boolean {
  if (lineOf(stroke.line) !== "solid") return false;
  // 荧光笔必须整条重画（插3，2026-11-28）。它按 multiply 画，分段时同一处被不同段各乘一次：
  // 笔迹自己回折/交叉的地方就会一层层压深（实测绕圈 4 秒 alpha 从 89 叠到 193，
  // 抬笔后整条一次 fill 又回到 89 —— 就是用户报的「写着写着突然变黑、松手又对了」）。
  // 整条一次 fill 时重叠只算一次，与抬笔后的样子逐像素相同。
  if (stroke.tool === "highlighter") return false;
  if (stroke.tool === "pen" && (stroke.tip === "calligraphy" || stroke.nib === "chisel")) return false;
  return true;
}

export class LiveInk {
  private canvas: HTMLCanvasElement | null = null;
  private ctx: CanvasRenderingContext2D | null = null;
  /** 已经写满的段烘在这里，每帧贴回来，不再重算。 */
  private baked: HTMLCanvasElement | null = null;
  private bakedCtx: CanvasRenderingContext2D | null = null;
  private view: Viewport | null = null;
  private style: InkStyle | null = null;
  private invert = false;
  /** 已经画到第几个点。 */
  private seen = 0;
  /** 烘进 baked 的点索引：永远是 SEG 的整数倍（整条拟合的段边界）。 */
  private bound = 0;
  /** baked 里最后一段的末采样点，末段接着它画。 */
  private head: Sample | null = null;
  /** 上一帧末段占了哪块（页面坐标），这一帧要把它擦掉重画。 */
  private dirty: Box | null = null;
  /** 画布尺寸：缩放一变 React 会重设 width/height，内容跟着没了，必须重来。 */
  private w = 0;
  private h = 0;
  /** 这一笔已经收笔，等 ink 层画出来再清这一层。 */
  private clearWhenPainted = false;
  /** 上一次「整条重画」的时刻（只给有花样的笔用，见 draw 里的节流）。 */
  private styledAt = 0;
  /** 笔迹预测开关（设置项 inkPredict），由 setStyle 每次渲染时带进来。 */
  private predict = true;
  /** 最近 4 个真实末点的样本（页面坐标 + performance.now()），用来估当前笔速。 */
  private recent: { x: number; y: number; t: number }[] = [];

  attach(canvas: HTMLCanvasElement | null): void {
    this.canvas = canvas;
    this.ctx = canvas ? canvas.getContext("2d") : null;
    if (!canvas) {
      this.seen = 0;
      this.baked = null;
      this.bakedCtx = null;
    }
  }

  /** 笔的观感参数跟着设置走；活笔层每次画之前取当前值，改设置立刻生效。 */
  setStyle(style: InkStyle, invert: boolean, predict = true): void {
    this.style = style;
    this.invert = invert;
    this.predict = predict;
  }

  /** 活笔层能不能用。用不了就退回老路（ink 层每帧重画整条），不能把线画丢。 */
  get ready(): boolean {
    return !!this.ctx;
  }

  /** 落笔：清空这一层，从头开始。 */
  begin(view: Viewport): void {
    const ctx = this.ctx;
    const canvas = this.canvas;
    if (!ctx || !canvas) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "source-over";
    applyPageTransform(ctx, view);
    this.view = view;
    this.w = canvas.width;
    this.h = canvas.height;
    this.seen = 0;
    this.bound = 0;
    this.head = null;
    this.dirty = null;
    this.clearWhenPainted = false;
    this.recent = [];
    this.resetBaked(canvas.width, canvas.height, view);
  }

  private resetBaked(w: number, h: number, view: Viewport): void {
    if (!this.baked || this.baked.width !== w || this.baked.height !== h) {
      this.baked = this.canvas ? document.createElement("canvas") : null;
      if (this.baked) {
        this.baked.width = w;
        this.baked.height = h;
      }
      this.bakedCtx = this.baked ? this.baked.getContext("2d") : null;
    }
    const bctx = this.bakedCtx;
    if (!bctx) return;
    bctx.setTransform(1, 0, 0, 1, 0, 0);
    bctx.clearRect(0, 0, w, h);
    bctx.globalAlpha = 1;
    bctx.globalCompositeOperation = "source-over";
    applyPageTransform(bctx, view);
  }

  /** 把颜色/透明度/混合方式设到指定画布上。 */
  private styleCtx(ctx: CanvasRenderingContext2D, stroke: Stroke, style: InkStyle): void {
    ctx.save();
    ctx.globalAlpha = strokeAlpha(stroke, style);
    const color = this.invert ? invertHex(stroke.color) : stroke.color;
    ctx.fillStyle = color;
    if (stroke.tool === "highlighter" && style.highlighterFlat) {
      ctx.globalCompositeOperation = "multiply";
    }
  }

  /**
   * 把这一笔新长出来的那段画上去。没新点就什么都不做（开销只有几次比较）。
   * 只有「点数往回缩」或「画布尺寸变了」才整条重来 —— 正常写字一次都不会碰上。
   */
  draw(stroke: Stroke): void {
    const ctx = this.ctx;
    const canvas = this.canvas;
    const style = this.style;
    const view = this.view;
    if (!ctx || !canvas || !style || !view) return;
    const pts = stroke.points;
    const n = pts.length;
    if (n === 0) return;
    if (canvas.width !== this.w || canvas.height !== this.h) {
      this.begin(view);
    } else if (n < this.seen) {
      this.begin(view);
    } else if (n === this.seen) {
      return;
    }

    // 有花样的笔（S29）：虚线相位、波浪相位都跟整条笔迹的长度有关，
    // 「只画新长出来的一小段」会让每一小段各自从相位 0 起算，画出来是断错的。
    // 书法/斜头也一样：它们按整条的方向和长度调形状，切一段算会走样。
    // 这一路整条重画，节流到约一帧一次（rawupdate 一个点来一次，不节流会白烧 CPU）。
    if (!canIncrement(stroke)) {
      const now = typeof performance !== "undefined" ? performance.now() : Date.now();
      if (this.seen > 0 && now - this.styledAt < 20) return;
      this.styledAt = now;
      this.paintWhole(stroke, view, style);
      this.seen = n;
      this.dirty = null;
      return;
    }

    this.bakeFullSegments(stroke, style);

    // 插38：记下这个真实末点（页面坐标 + 到达时刻；用画出来的时刻，就是事件抵达 WebView 的时刻）。
    // 只读不写 stroke.points —— 预测点只放在临时伪 stroke 里，抬手/落盘/撤销看到的仍是真实点。
    const tNow = typeof performance !== "undefined" ? performance.now() : Date.now();
    const lp = pts[n - 1];
    this.recent.push({ x: lp.x, y: lp.y, t: tNow });
    if (this.recent.length > 4) this.recent.shift();

    // 末段（bound 之后还没写满的那几个点）：每来一个点形状都会变，必须重画。
    // 预测点只在 sampleStroke 用的伪 stroke 里，连 boxOf 算脏区时也一起算进去，
    // 下一个真实点到来时连预测尾巴带真末段整块擦掉重画（L4：不留残影）。
    const pred = this.predictPoint(stroke, view);
    const tailStroke: Stroke = pred ? { ...stroke, points: [...pts, pred] } : stroke;
    const tail = sampleStroke(tailStroke, style, undefined, this.bound);
    let body = tail;
    if (this.bound > 0 && this.head && tail.length > 1) {
      body = [this.head, ...tail.slice(1)];
    }
    const now = boxOf(body);
    const wipe = union(this.dirty, now);
    if (wipe && this.baked && this.bakedCtx) {
      const box = deviceBox(wipe, view, canvas.width, canvas.height);
      const bw = box.x1 - box.x0;
      const bh = box.y1 - box.y0;
      if (bw > 0 && bh > 0) {
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.globalAlpha = 1;
        ctx.globalCompositeOperation = "source-over";
        ctx.clearRect(box.x0, box.y0, bw, bh);
        // 把这一块「已经烘好的段」原样贴回来，再画新的末段。
        ctx.drawImage(this.baked, box.x0, box.y0, bw, bh, box.x0, box.y0, bw, bh);
        applyPageTransform(ctx, view);
      }
    }
    if (body.length > 0) {
      this.styleCtx(ctx, stroke, style);
      fillOutline(ctx, body, nibCap(stroke));
      ctx.restore();
    }
    this.dirty = now;
    this.seen = n;
  }

  /**
   * 插38：按最近两个真实点的位移/时间估笔画速度，把末点沿运动方向往前推 LEAD_MS 的一小段。
   * 只在分段增量的实线笔上生效：荧光笔/虚线/波浪/书法/斜头整条重画，不预测；
   * 慢写前伸不足 MIN_PX 返回 null（不抖）；高速封顶 CAP_PX。不改 stroke.points。
   */
  private predictPoint(stroke: Stroke, view: Viewport): InkPoint | null {
    if (!this.predict) return null;
    if (!canIncrement(stroke)) return null;
    const pts = stroke.points;
    if (pts.length < 2 || this.recent.length < 2) return null;
    const last = this.recent[this.recent.length - 1];
    const prev = this.recent[this.recent.length - 2];
    let dt = last.t - prev.t;
    if (!(dt > 0)) dt = 1;
    const vx = (last.x - prev.x) / dt;
    const vy = (last.y - prev.y) / dt;
    const speedPx = Math.hypot(vx, vy) * view.scale; // CSS px / ms
    let distPx = speedPx * PREDICT_LEAD_MS;
    if (distPx < PREDICT_MIN_PX) return null;
    if (distPx > PREDICT_CAP_PX) distPx = PREDICT_CAP_PX;
    const len = Math.hypot(vx, vy);
    if (!(len > 0)) return null;
    const distPage = distPx / view.scale;
    return {
      x: last.x + (vx / len) * distPage,
      y: last.y + (vy / len) * distPage,
      p: pts[pts.length - 1].p,
    };
  }

  /**
   * 把刚写满的段烘进 baked：每 11 个点一次，一次只算一段。
   * 起点取段边界、且截断到这一段末尾，所以算出来的形状与收笔后整条重画逐点相同。
   */
  private bakeFullSegments(stroke: Stroke, style: InkStyle): void {
    const bctx = this.bakedCtx;
    if (!bctx) return;
    const pts = stroke.points;
    let bakedNow = false;
    while (this.bound + SEG <= pts.length - 1) {
      const next = this.bound + SEG;
      // 多带一个点：整条拟合里 next 是中间点、会参与平滑，这里也得让它被平滑，
      // 否则这一段的末点位置与整条算出来的差半个点，接缝就对不上。
      const cut: Stroke = { ...stroke, points: pts.slice(0, next + 2) };
      const samples = sampleStroke(cut, style, undefined, this.bound, next);
      if (samples.length === 0) {
        this.bound = next;
        continue;
      }
      const body = this.bound === 0 ? samples : samples.slice(1);
      if (body.length > 0) {
        this.styleCtx(bctx, stroke, style);
        fillOutline(bctx, body, nibCap(stroke));
        bctx.restore();
      }
      this.head = samples[samples.length - 1];
      this.bound = next;
      bakedNow = true;
    }
    // 烘的时候可能盖到刚才擦掉的区域，那边反正会整体重贴，不用管；
    // 只要保证末段重画时会贴着 baked 的最新内容就行。
    void bakedNow;
  }

  /**
   * 整条重画（有花样的笔、书法、斜头）。
   * 和 drawStroke 走同一份 sampleStroke + styleRuns + fillOutline。
   */
  private paintWhole(stroke: Stroke, view: Viewport, style: InkStyle): void {
    const ctx = this.ctx;
    const canvas = this.canvas;
    if (!ctx || !canvas) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "source-over";
    applyPageTransform(ctx, view);
    const samples = sampleStroke(stroke, style);
    if (samples.length === 0) return;
    this.styleCtx(ctx, stroke, style);
    const line = lineOf(stroke.line);
    for (const run of styleRuns(samples, line)) fillOutline(ctx, run, nibCap(stroke));
    ctx.restore();
  }

  /** 收笔了：先别清，等 ink 层把这一笔画出来。 */
  done(): void {
    this.clearWhenPainted = true;
  }

  /** ink 层刚重画完，这时候清掉活笔层不会闪。 */
  afterPaint(): void {
    if (!this.clearWhenPainted) return;
    this.clearWhenPainted = false;
    this.clear();
  }

  /** 这一笔不要了（双指缩放上来时），立刻清。 */
  clear(): void {
    const ctx = this.ctx;
    const canvas = this.canvas;
    this.seen = 0;
    this.bound = 0;
    this.head = null;
    this.dirty = null;
    this.recent = [];
    if (!ctx || !canvas) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "source-over";
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (this.view) applyPageTransform(ctx, this.view);
    if (this.bakedCtx) {
      this.bakedCtx.setTransform(1, 0, 0, 1, 0, 0);
      this.bakedCtx.clearRect(0, 0, canvas.width, canvas.height);
      if (this.view) applyPageTransform(this.bakedCtx, this.view);
    }
  }
}
