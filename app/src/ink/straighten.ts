// 写完停住以后把接近直线的笔迹拉直。纯几何，不碰 React。
//
// 判定分两条，两条都过才算「本身就接近直线」：
// 1. 偏离：每个取样点到首末连线的距离，最大值不能超过 maxDev（点）。
//    maxDev 取 min(2.0, 弦长 × 0.045)——短笔画容差跟着变紧，
//    否则一条 30 点的短横线会被放宽 2 点，圆弧也会被拉直。
// 2. 长度：沿着笔迹走的总长度不能比直线距离长太多（默认 1.06 倍）。
//    这一条挡住「来回蹭」的抖线：它的最大偏离也很小，但长度明显更长。
import { pointToSegment } from "./geometry";
import type { InkPoint } from "./types";

export interface StraightInfo {
  /** 首点到末点的直线距离（点）。 */
  chord: number;
  /** 取样点到这条直线的最大距离（点）。 */
  maxDev: number;
  /** 沿着笔迹走的长度（点）。 */
  pathLen: number;
  /** 允许的最大偏离（点）。 */
  limit: number;
  /** 长度比：pathLen / chord。 */
  stretch: number;
  straight: boolean;
}

/** 量这一笔离直线有多远。点数少于 3、或者短得看不出方向，一律不算直线。 */
export function measureStraight(points: InkPoint[], bulge = 0.045): StraightInfo {
  const empty: StraightInfo = {
    chord: 0,
    maxDev: 0,
    pathLen: 0,
    limit: 0,
    stretch: 1,
    straight: false,
  };
  if (points.length < 3) return empty;
  const a = points[0];
  const b = points[points.length - 1];
  const chord = Math.hypot(b.x - a.x, b.y - a.y);
  if (chord < 4) return { ...empty, chord };
  let maxDev = 0;
  for (const p of points) {
    const d = pointToSegment(p.x, p.y, a.x, a.y, b.x, b.y);
    if (d > maxDev) maxDev = d;
  }
  let pathLen = 0;
  for (let i = 1; i < points.length; i++) {
    pathLen += Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
  }
  const limit = Math.min(2, chord * bulge);
  const stretch = pathLen / chord;
  const straight = maxDev <= limit && stretch <= 1.06;
  return { chord, maxDev, pathLen, limit, stretch, straight };
}

/** 是不是一条该被拉直的线。 */
export function isNearlyStraight(points: InkPoint[], bulge = 0.045): boolean {
  return measureStraight(points, bulge).straight;
}

/**
 * 拉直：只留首末两点，压力取两端平均。
 * 因为点数从几十个变成 2 个，原来的手绘形状就没有了——所以调用方必须把
 * 拉直前的样子记进撤销栈，撤销要能回到手绘原样。
 */
export function straightenPoints(points: InkPoint[]): InkPoint[] {
  if (points.length < 2) return points.slice();
  const a = points[0];
  const b = points[points.length - 1];
  return [
    { x: a.x, y: a.y, p: a.p },
    { x: b.x, y: b.y, p: (a.p + b.p) / 2 },
  ];
}
