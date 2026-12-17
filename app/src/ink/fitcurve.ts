// 笔画曲线的拟合。做法照原程序 drawboard-ink-lib.dll：
// 递归的三次贝塞尔最小二乘拟合（Schneider 1988 那篇），常数也取自原程序。
// 依据和地址见 MECHANICS.md。纯计算，不碰 React，也不碰 DOM。
import type { InkPoint } from "./types";

/** 原程序 .rdata 0x18001eb98：判定「退化」的阈值。 */
export const FIT_EPSILON = 1e-6;
/** 0x18001ebc8：控制柄最长可以是弦长的 2 倍。 */
const ALPHA_MAX_FACTOR = 2.0;
/** 0x18001ebd0：退化成直线时，控制柄取弦长的 1/3。 */
const ALPHA_FALLBACK_DIVISOR = 3.0;
/** 0x180019140 里的 `if (4 < local_140)`：最多重参数化 5 轮。 */
const MAX_REPARAM_PASSES = 5;

export interface Vec {
  x: number;
  y: number;
}

/** 一条三次贝塞尔，附带它覆盖原始点的下标范围，用来在采样时插值压力。 */
export interface Cubic {
  p0: Vec;
  c1: Vec;
  c2: Vec;
  p1: Vec;
  from: number;
  to: number;
  straight: boolean;
}

function vec(x: number, y: number): Vec {
  return { x, y };
}

function add(a: Vec, b: Vec): Vec {
  return { x: a.x + b.x, y: a.y + b.y };
}

function sub(a: Vec, b: Vec): Vec {
  return { x: a.x - b.x, y: a.y - b.y };
}

function mul(a: Vec, k: number): Vec {
  return { x: a.x * k, y: a.y * k };
}

function dot(a: Vec, b: Vec): number {
  return a.x * b.x + a.y * b.y;
}

function lengthOf(a: Vec): number {
  return Math.hypot(a.x, a.y);
}

/** 单位化；长度为 0 时返回零向量（原程序里对应 DBL_EPSILON 的判断）。 */
function unit(a: Vec): Vec {
  const l = lengthOf(a);
  return l < FIT_EPSILON ? vec(0, 0) : vec(a.x / l, a.y / l);
}

/** 三次贝塞尔在 t 处的点。 */
export function bezierAt(b: Cubic, t: number): Vec {
  const mt = 1 - t;
  const a = mt * mt * mt;
  const bb = 3 * mt * mt * t;
  const c = 3 * mt * t * t;
  const d = t * t * t;
  return vec(
    a * b.p0.x + bb * b.c1.x + c * b.c2.x + d * b.p1.x,
    a * b.p0.y + bb * b.c1.y + c * b.c2.y + d * b.p1.y,
  );
}

/** 三次贝塞尔在 t 处的导函数，牛顿迭代要用。 */
function bezierDerivative(b: Cubic, t: number): Vec {
  const mt = 1 - t;
  const a = 3 * mt * mt;
  const bb = 6 * mt * t;
  const c = 3 * t * t;
  return vec(
    a * (b.c1.x - b.p0.x) + bb * (b.c2.x - b.c1.x) + c * (b.p1.x - b.c2.x),
    a * (b.c1.y - b.p0.y) + bb * (b.c2.y - b.c1.y) + c * (b.p1.y - b.c2.y),
  );
}

/** 按弦长给每个点分配一个 0~1 的参数。 */
function chordLengthParameterize(pts: InkPoint[], first: number, last: number): number[] {
  const u: number[] = [0];
  for (let i = first + 1; i <= last; i++) {
    u.push(u[u.length - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y));
  }
  const total = u[u.length - 1];
  if (total < FIT_EPSILON) return u.map((_, i) => (i === 0 ? 0 : 1));
  return u.map((v) => v / total);
}

/**
 * 用最小二乘解两个控制柄的长度（原程序 0x1800198a0）。
 * 解出来的 alpha 太短、太长或算出 NaN，都退回「弦长 / 3」。
 */
function generateBezier(
  pts: InkPoint[],
  first: number,
  last: number,
  u: number[],
  tan1: Vec,
  tan2: Vec,
): Cubic {
  const n = last - first + 1;
  const p0 = vec(pts[first].x, pts[first].y);
  const p3 = vec(pts[last].x, pts[last].y);
  let c00 = 0;
  let c01 = 0;
  let c11 = 0;
  let x0 = 0;
  let x1 = 0;
  for (let i = 0; i < n; i++) {
    const t = u[i] ?? 0;
    const mt = 1 - t;
    const w0 = mt * mt * mt;
    const w1 = 3 * mt * mt * t;
    const w2 = 3 * mt * t * t;
    const w3 = t * t * t;
    const a1 = mul(tan1, w1);
    const a2 = mul(tan2, w2);
    c00 += dot(a1, a1);
    c01 += dot(a1, a2);
    c11 += dot(a2, a2);
    const p = pts[first + i];
    const rest = vec(
      w0 * p0.x + w1 * p0.x + w2 * p3.x + w3 * p3.x,
      w0 * p0.y + w1 * p0.y + w2 * p3.y + w3 * p3.y,
    );
    const tmp = sub(vec(p.x, p.y), rest);
    x0 += dot(a1, tmp);
    x1 += dot(a2, tmp);
  }

  const det = c00 * c11 - c01 * c01;
  let alphaL = 0;
  let alphaR = 0;
  if (Math.abs(det) > FIT_EPSILON) {
    alphaL = (x0 * c11 - c01 * x1) / det;
    alphaR = (c00 * x1 - x0 * c01) / det;
  } else if (c00 + c01 > FIT_EPSILON) {
    alphaL = alphaR = x0 / c00;
  } else if (c11 + c01 > FIT_EPSILON) {
    alphaL = alphaR = x1 / c11;
  }

  const dist = lengthOf(sub(p3, p0));
  const tooSmall = dist * FIT_EPSILON;
  const tooBig = dist * ALPHA_MAX_FACTOR;
  if (
    !Number.isFinite(alphaL) ||
    !Number.isFinite(alphaR) ||
    alphaL < tooSmall ||
    alphaR < tooSmall ||
    alphaL > tooBig ||
    alphaR > tooBig
  ) {
    alphaL = dist / ALPHA_FALLBACK_DIVISOR;
    alphaR = dist / ALPHA_FALLBACK_DIVISOR;
  }

  return {
    p0,
    c1: add(p0, mul(tan1, alphaL)),
    c2: add(p3, mul(tan2, alphaR)),
    p1: p3,
    from: first,
    to: last,
    straight: false,
  };
}

/** 这一条曲线和原始点的最大偏差（平方），顺带记下偏得最远的那个点。 */
function maxError(
  pts: InkPoint[],
  first: number,
  last: number,
  bez: Cubic,
  u: number[],
): { maxDist: number; split: number } {
  let maxDist = 0;
  let split = Math.floor((first + last) / 2);
  for (let i = first + 1; i < last; i++) {
    const q = bezierAt(bez, u[i - first] ?? 0);
    const d = (q.x - pts[i].x) * (q.x - pts[i].x) + (q.y - pts[i].y) * (q.y - pts[i].y);
    if (d >= maxDist) {
      maxDist = d;
      split = i;
    }
  }
  return { maxDist, split };
}

/** 牛顿迭代重新分配每个点的参数，让曲线更贴合实际点。 */
function reparameterize(
  pts: InkPoint[],
  first: number,
  last: number,
  u: number[],
  bez: Cubic,
): number[] {
  const out: number[] = [];
  for (let i = 0; i <= last - first; i++) {
    const t = u[i] ?? 0;
    const d = bezierDerivative(bez, t);
    const dd = dot(d, d);
    if (dd < FIT_EPSILON) {
      out.push(t);
      continue;
    }
    const q = bezierAt(bez, t);
    const p = vec(pts[first + i].x, pts[first + i].y);
    out.push(t - dot(d, sub(q, p)) / dd);
  }
  return out;
}

/** 原程序判定「够近了」的式子：最大偏差平方 < 公差² + 公差（0x180019140）。 */
function toleranceSquared(tolerance: number): number {
  return tolerance * tolerance + tolerance;
}

export function fitCubic(
  pts: InkPoint[],
  first: number,
  last: number,
  tan1: Vec,
  tan2: Vec,
  tolerance: number,
  out: Cubic[],
): void {
  const count = last - first + 1;
  const p0 = vec(pts[first].x, pts[first].y);
  const p3 = vec(pts[last].x, pts[last].y);
  if (count <= 2) {
    out.push({
      p0,
      c1: add(p0, mul(sub(p3, p0), 1 / 3)),
      c2: add(p0, mul(sub(p3, p0), 2 / 3)),
      p1: p3,
      from: first,
      to: last,
      straight: true,
    });
    return;
  }

  const threshold = toleranceSquared(tolerance);
  let u = chordLengthParameterize(pts, first, last);
  let bez = generateBezier(pts, first, last, u, tan1, tan2);
  let err = maxError(pts, first, last, bez, u);

  for (let pass = 0; pass < MAX_REPARAM_PASSES && err.maxDist >= threshold; pass++) {
    u = reparameterize(pts, first, last, u, bez);
    bez = generateBezier(pts, first, last, u, tan1, tan2);
    err = maxError(pts, first, last, bez, u);
  }

  if (err.maxDist < threshold) {
    out.push(bez);
    return;
  }

  // 还是不够贴合：在中点切开，两边各拟合一条。切不动就退化成直线，避免无限递归。
  const split = err.split;
  if (split <= first || split >= last) {
    out.push({ ...bez, straight: true });
    return;
  }
  const midTangent = unit(sub(vec(pts[split].x, pts[split].y), vec(pts[split - 1].x, pts[split - 1].y)));
  fitCubic(pts, first, split, tan1, mul(midTangent, -1), tolerance, out);
  fitCubic(pts, split, last, midTangent, tan2, tolerance, out);
}

/**
 * 把一串采到的点拟合成若干条三次贝塞尔（原程序 0x1800162a0 入口的做法：
 * 两端切线取首两点、末两点的方向）。
 * 一次拟合整条笔迹只适合已经画完的笔画；边写边画用 fitCurveStable 那个分段版本。
 */
export function fitCurve(points: InkPoint[], tolerance: number): Cubic[] {
  const out: Cubic[] = [];
  const n = points.length;
  if (n < 2) return out;
  const tan1 = unit(sub(vec(points[1].x, points[1].y), vec(points[0].x, points[0].y)));
  const tan2 = unit(sub(vec(points[n - 2].x, points[n - 2].y), vec(points[n - 1].x, points[n - 1].y)));
  fitCubic(points, 0, n - 1, tan1, tan2, Math.max(tolerance, 1e-3), out);
  return out;
}
