// 笔尖的三种「粗细怎么变」：固定宽度、可变宽度、书法。
// 单独一个文件：屏幕绘制（ink/stroke.ts）和 PDF 导出都走同一份法则，
// 界面那边（useInkInput.ts）只用这里算「这一刻下笔多重」。
//
// 单位说明：粗细全程是「点」（pt，1/72 英寸），这里一处乘法都没做单位换算，
// 存进去多少、画出来就是多少，导出到 PDF 也是同一个数。
import { clamp } from "./geometry";
import type { Sample } from "./stroke";
import type { Stroke } from "./types";

export type TipMode = "fixed" | "variable" | "calligraphy";

/** 面板上三张卡片（顺序就是画出来的顺序）。 */
export const TIP_MODES: { id: TipMode; label: string; note: string }[] = [
  { id: "fixed", label: "固定宽度", note: "全程等宽，画几何图形最工整" },
  { id: "variable", label: "可变宽度", note: "画得慢就粗、画得快就细" },
  { id: "calligraphy", label: "书法", note: "竖粗横细，起收有笔锋" },
];

export function isTipMode(value: unknown): value is TipMode {
  return value === "fixed" || value === "variable" || value === "calligraphy";
}

/** 起笔前三个点的宽度斜坡：刚落笔那一下压力普遍偏大，不压一点必然起头一团。 */
const START_RAMP = [0.55, 0.75, 0.9];

/**
 * 压力/速度换算成「下笔多重」的系数。上限正好是 1（也就是设的粗细本身），
 * 只会往细里变，不会把 4 pt 的笔画出 5 pt 来 —— 这样「滑条上写 4、纸上量 4」才对得上。
 */
function variableFactor(p: number): number {
  return Math.min(1, 0.1 + 1.35 * Math.pow(clamp(p, 0.02, 1), 1.6));
}

/* ---------------------------------------------------------------- 压感曲线 */

export type PressureCurve = "soft" | "normal" | "hard";

/** 设置里「压感曲线」三选一。 */
export const PRESSURE_CURVES: { id: PressureCurve; label: string; note: string }[] = [
  { id: "soft", label: "柔和", note: "轻轻一碰就变粗，粗细跨度最大" },
  { id: "normal", label: "标准", note: "手势轻重和线条粗细一比一" },
  { id: "hard", label: "硬朗", note: "要使劲才变粗，轻写更细更利" },
];

export function isPressureCurve(value: unknown): value is PressureCurve {
  return value === "soft" || value === "normal" || value === "hard";
}

const CURVE_EXP: Record<PressureCurve, number> = { soft: 0.55, normal: 1, hard: 1.9 };

/**
 * 一笔下笔时记下的压感参数。跟着笔迹走，所以改设置只影响之后画的笔迹，
 * 已经画好的那些粗细一点都不会变。
 */
export interface PressureCfg {
  curve: PressureCurve;
  /** 灵敏度 0~100，50 是中性（不变） */
  sense: number;
  /**
   * 轻写变细（S22）：压力 → 宽度那条曲线的指数。1.4 是默认（0.2 的压力只出 0.3 倍宽），
   * 越大轻写越细。老笔迹没有这一项，仍按 curve 自己那套算，画出来一点都不会变。
   */
  gamma?: number;
}

/** 默认的轻写指数：0.2 的压力大约出 0.3 倍宽。 */
export const GAMMA_DEFAULT = 1.4;
/** 轻写色阶的两头：压到底只剩 0.12 倍宽，压满 1.75 倍。 */
const LIGHT_FLOOR = 0.12;
const LIGHT_TOP = 1.75;

/**
 * 压感曲线：压力 → 线宽倍数。
 * 老法则（没有 gamma 的笔迹）：最细不低于 20%、最粗不超过 200%，曲线换指数。
 * 新法则（S22，带 gamma）：把低压段压得更低 —— 用户实测「轻轻的写字，笔画也很粗」，
 * 根子就在 0.2 的压力也出了 0.5 倍多的宽。新曲线 0.2 压力只出 0.3 倍宽。
 * 灵敏度把压力整体放大或缩小（0.4 倍 ~ 1.6 倍），gamma 与「压感曲线」一起定指数。
 */
export function curveFactor(p: number, cfg: PressureCfg, pressureWeight: number): number {
  const sense = clamp(cfg.sense, 0, 100);
  const gain = 0.4 + 1.2 * (sense / 100);
  const q = clamp(clamp(p, 0.02, 1) * gain, 0.02, 1);
  const weight = clamp(pressureWeight, 0.4, 2.5);
  if (typeof cfg.gamma === "number" && Number.isFinite(cfg.gamma)) {
    const exp = clamp(CURVE_EXP[cfg.curve] * weight * clamp(cfg.gamma, 0.5, 3), 0.2, 4);
    return clamp(LIGHT_FLOOR + (LIGHT_TOP - LIGHT_FLOOR) * Math.pow(q, exp), LIGHT_FLOOR, LIGHT_TOP);
  }
  const exp = clamp(CURVE_EXP[cfg.curve] * weight, 0.2, 4);
  return clamp(0.2 + 1.8 * Math.pow(q, exp), 0.2, 2);
}

/**
 * 一点画多粗。stroke.tip 没写（老文档里的笔迹）时按老法则算，
 * 这样打开旧卷子一个像素都不会变。
 *
 * 固定宽度：一直是设的那个数；书法：也一直是设的那个数，粗细微调全交给
 * shapeCalligraphy 按笔画方向做（竖粗横细 + 两头笔锋），两边不打架 ——
 * 否则「按方向调制」和「按速度调制」叠在一起，竖着写快了反而比横着写慢还细。
 */
export function tipWidth(stroke: Stroke, pressure: number, pressureWeight: number): number {
  const tip = stroke.tip;
  // 带压感参数的新笔迹：走「压感曲线」（20%~200% 那一套）。
  // 固定宽度和书法两种笔尖有自己的规矩，不掺进来。
  if (stroke.pc && (!tip || tip === "variable")) {
    return stroke.width * curveFactor(pressure, stroke.pc, pressureWeight);
  }
  if (!tip || tip === "fixed" || tip === "calligraphy") {
    if (tip) return stroke.width;
    const gamma = 1 / clamp(pressureWeight, 0.4, 2.5);
    return stroke.width * (0.35 + 0.65 * Math.pow(clamp(pressure, 0.02, 1), gamma));
  }
  return stroke.width * variableFactor(pressure);
}

/**
 * 收笔收锋。Surface 这笔（以及不少 Windows 笔）抬起来前压力会往上跳一跳，
 * 结果最后半厘米鼓成一坨——用户说的「收笔处一大坨」就是它。
 * 末两点按 0.82 / 0.7 收一下：既压掉那坨，又像真的收笔（真写字也收锋）。
 * 少于 4 个点的不动（点一下就是一个墨点，别把它削细）。
 */
export function taperStrokeEnd(stroke: Stroke): void {
  const pts = stroke.points;
  const n = pts.length;
  if (n < 4) return;
  pts[n - 1] = { ...pts[n - 1], p: pts[n - 1].p * 0.62 };
  pts[n - 2] = { ...pts[n - 2], p: pts[n - 2].p * 0.78 };
}

/**
 * 书法：按笔画方向调制（竖向笔画最粗、横向最细），两头收成笔锋。
 * 直接在采样点串上改粗细，位置不动，所以屏幕和 PDF 还是同一串点。
 */
export function shapeCalligraphy(samples: Sample[]): void {
  const n = samples.length;
  if (n < 3) return;
  const taper = Math.max(3, Math.round(n * 0.08));
  for (let i = 0; i < n; i++) {
    const a = samples[Math.max(0, i - 1)];
    const b = samples[Math.min(n - 1, i + 1)];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy);
    // 竖向（dy 大）靠近 1，横向（dx 大）靠近 0.42。
    const vertical = len < 1e-6 ? 0.7 : Math.abs(dy) / len;
    let gain = 0.42 + 0.58 * vertical;
    // 起笔、收笔各收一段，做出笔锋。
    if (i < taper) gain *= 0.55 + 0.45 * (i / taper);
    else if (i >= n - taper) gain *= 0.55 + 0.45 * ((n - 1 - i) / taper);
    samples[i].w = Math.max(0.12, samples[i].w * gain);
  }
}

/**
 * 速度（页面点 / 毫秒）→ 下笔多重。
 * 0.35 以下算「稳着写」，给满值（等于设的粗细）；越划越快越细，1.5 以上到底（0.2 倍）。
 * 这样平时写字粗细基本就是设的那个数，只有真的甩笔才看得见细下去。
 */
function speedStrength(speed: number): number {
  const t = (speed - 0.35) / 1.15;
  return clamp(1 - t * 0.8, 0.2, 1);
}

/**
 * 一笔里「这一刻多重」的取法：
 * 1. 真笔（pointerType 是 pen）而且压力真的在变 → 用压感；
 * 2. 其余（鼠标、触摸、驱动把压力死报成 0 或 0.5 的笔）→ 用速度模拟。
 * 速度取最近几点做滑动平均，避免一笔里粗细忽粗忽细。
 * 返回的 0~1 存进取样点的 p 里，跟着笔迹一起落盘，重画时不用再算。
 */
export class StrengthSense {
  private pointerType: string;
  private speedSim: boolean;
  private rawCount = 0;
  private rawLo = Number.POSITIVE_INFINITY;
  private rawHi = Number.NEGATIVE_INFINITY;
  /** 这一笔里压力变过没有。变过一次就永远按真压感走（见 constantPressure）。 */
  private hadVariance = false;
  private speeds: number[] = [];
  private strength = 1;
  private fresh = true;
  /** 上一个「已修正」的原始压力，用来识别单点尖峰。 */
  private lastRaw = 0.3;
  /** 上一个输出的目标强度，用来限速。初值取 0.3：多数人正常书写的压力就在 0.2~0.4 之间，
   *  从 0.5 起会给起笔留太多余量（尖峰压不住）。 */
  private prevTarget = 0.3;
  /** 起笔第几个点（做斜坡用）。 */
  private pump = 0;
  private lastX = 0;
  private lastY = 0;
  private lastT = 0;

  /**
   * speedSim：鼠标/触控板要不要「按速度模拟压感」（设置里「鼠标按速度模拟压感」，默认关）。
   * 关着的时候鼠标、触控板、手指一律恒定粗细；手写笔永远用它自己报的压力，不受这个开关影响。
   */
  constructor(pointerType: string, speedSim = false) {
    this.pointerType = pointerType;
    this.speedSim = speedSim;
  }

  /**
   * 压力是不是「死值」。有些笔的驱动根本不测压力，一通到底报 0、报 0.5（浏览器给鼠标的默认值）
   * 或者报满 1。只有「从落笔到现在一直几乎不动」而且正好卡在这几个值上才算死值 ——
   * 一支笔稳稳按着 0.2 画完，那是真的压感，不能当死值。
   *
   * 为什么看「整笔」而不是最近几个点（2026-11-20 S31 修）：以前只看最近 6 个点，
   * 轻写时笔尖稍微一抬、驱动连着几个点全报 0，就被判成死值、当场切成「按速度模拟」，
   * 稳着写速度慢 → 直接给满宽 → 一条细线中间鼓出一个纺锤形的粗段（用户报的 F5）。
   * 现在改成：只要这一笔里压力变过一次，就永远不判死值，中途不会再翻脸。
   */
  private get constantPressure(): boolean {
    if (this.rawCount < 4 || this.hadVariance) return false;
    return this.rawLo <= 0.02 || Math.abs(this.rawLo - 0.5) < 0.02 || this.rawLo >= 0.98;
  }

  push(x: number, y: number, t: number, rawPressure: number): number {
    const rp = Number.isFinite(rawPressure) ? rawPressure : 0.5;
    this.rawCount += 1;
    this.rawLo = Math.min(this.rawLo, rp);
    this.rawHi = Math.max(this.rawHi, rp);
    if (this.rawHi - this.rawLo >= 0.02) this.hadVariance = true;

    let target: number;
    if (this.pointerType === "pen" && !this.constantPressure) {
      // 真压感，但必须先滤掉驱动毛刺。Surface 笔（以及多数 Windows 笔）有两个老毛病：
      //   ① 笔尖刚碰到屏的那一下，压力常常直接顶到 1；
      //   ② 抬笔前的最后几个事件也会往上跳。
      // 直接采信就变成「起笔一坨、收笔一坨」——用户在 Surface 上实测到的就是这两处。
      let raw = clamp(rawPressure, 0.03, 1);
      // 单点尖峰：比上一点猛跳一大截，先按「最多涨 0.12」压回来。
      // 真人加力是一点一点来的（每点 0.02~0.05），一点跳 0.12 以上只可能是毛刺。
      if (raw - this.lastRaw > 0.12) raw = this.lastRaw + 0.12;
      // 限速：相邻两点之间压力最多变 0.2，线宽就不会跳。
      raw = clamp(raw, Math.max(0.03, this.prevTarget - 0.2), Math.min(1, this.prevTarget + 0.2));
      this.lastRaw = raw;
      // 起笔前三点做斜坡（0.55 / 0.75 / 0.9）：刚落笔那一下本来就压得重，不压一点必然起头一团。
      const ramp = START_RAMP[this.pump] ?? 1;
      if (this.pump < START_RAMP.length) this.pump += 1;
      target = clamp(raw * ramp, 0.03, 1);
    } else if (this.pointerType !== "pen" && !this.speedSim) {
      // 关掉了「鼠标按速度模拟压感」：鼠标/触控板/手指没有真压力，一律按满值走，线宽恒定。
      target = 1;
    } else {
      const dt = this.lastT > 0 ? Math.max(1, t - this.lastT) : 0;
      if (dt > 0) {
        const speed = Math.hypot(x - this.lastX, y - this.lastY) / dt;
        this.speeds.push(speed);
        if (this.speeds.length > 5) this.speeds.shift();
      }
      const avg = this.speeds.length ? this.speeds.reduce((a, b) => a + b, 0) / this.speeds.length : 0;
      target = this.speeds.length ? speedStrength(avg) : 1;
    }
    this.lastX = x;
    this.lastY = y;
    this.lastT = t;
    this.prevTarget = target;
    // 头几个点还没速度可算，一直顶着满值；一拿到速度就直接跟上。
    // 之后的平滑是「变细快、变粗慢」：甩笔时马上细下去，恢复时慢慢回来，
    // 这样既不会一笔里忽粗忽细地抖，也不会让粗细永远追不上手。
    if (this.fresh) {
      this.strength = target;
      this.fresh = false;
    } else if (target < this.strength) {
      this.strength = this.strength * 0.35 + target * 0.65;
    } else {
      this.strength = this.strength * 0.55 + target * 0.45;
    }
    return Math.round(clamp(this.strength, 0.03, 1) * 1000) / 1000;
  }
}
