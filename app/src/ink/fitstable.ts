// 分段拟合：按固定点数把一笔切成几段，每段各自拟合。
// 为什么必须分段：一次拟合整条笔迹，每来一个新点整条曲线都会重算一遍，
// 已经画出来的那截就会跟着跳（实测 1~2 个点，放大到 200% 时看得见在抖）。
//
// 关键约定：每一段的形状只由「段内和前一个点」决定，绝不看后面的点。
//   段首切线 = 前一个点指向段首（第一段没有前一个点，就用首两点）
//   段尾切线 = 段内倒数第二个点指向段尾
// 因为下一段的段首切线正好是上一段段尾切线的反向，接缝处切线连续，不会有折角；
// 而写满的段，它依赖的点已经固定，再往后写也不会改变它的形状——这就是不抖的根源。
import { fitCubic, type Cubic } from "./fitcurve";
import type { InkPoint } from "./types";

/** 每段多少点。太大整段还会乱动，太小切线变化太频繁。 */
const CHUNK = 12;
const EPS = 1e-6;

/**
 * 一段跨几个点（索引差）。段边界是 0, SEG, 2·SEG ……
 * 活笔层（ink/liveInk.ts）必须从这些边界上切开重算，否则它算出来的形状与
 * 收笔后整条重画的形状不一样，用户看到的就是「写完突然变一下」。
 */
export const SEG = CHUNK - 1;

export interface Vec2 {
  x: number;
  y: number;
}

function unit(dx: number, dy: number): Vec2 {
  const l = Math.hypot(dx, dy);
  return l < EPS ? { x: 0, y: 0 } : { x: dx / l, y: dy / l };
}

/**
 * 分段拟合。points 只会往后追加，从不修改已有点，
 * 所以「写满的段」每次算出来都一样。
 *
 * from：从第几个点开始算（默认 0）。传一个段边界（SEG 的整数倍）时，
 * 算出来的段与「整条从头算」完全一致 —— 活笔层靠这一点只重算末段，
 * 又能保证抬笔后整条重画时形状一点不变。
 */
export function fitCurveStable(
  points: InkPoint[],
  tolerance: number,
  chunk = CHUNK,
  from = 0,
): Cubic[] {
  const n = points.length;
  if (n < 2) return [];
  const tol = Math.max(tolerance, 1e-3);
  const out: Cubic[] = [];

  let start = Math.max(0, Math.min(from, n - 2));
  while (start < n - 1) {
    const end = Math.min(n - 1, start + chunk - 1);
    // 段首朝前的切线：第一段看首两点，其余段看「前一个点 → 段首」。
    const tan1 =
      start === 0
        ? unit(points[1].x - points[0].x, points[1].y - points[0].y)
        : unit(points[start].x - points[start - 1].x, points[start].y - points[start - 1].y);
    // 段尾朝后的切线：一律用段内最后两点，位置规则与段是否为末段无关。
    const tan2 = unit(
      points[end - 1].x - points[end].x,
      points[end - 1].y - points[end].y,
    );
    fitCubic(points, start, end, tan1, tan2, tol, out);
    if (end >= n - 1) break;
    start = end;
  }
  return out;
}
