// 一笔的「轮廓」：把采样点沿着法线往两边各让半个笔宽，围成一条闭合多边形，一次 fill（S22）。
//
// 为什么不再逐段 stroke：以前每两个采样点之间描一条带圆头的线，圆头在段与段之间互相叠加。
// 粗细在变的时候（可变宽度、压感），一拐弯就是在拐点处叠出好几层圆头 ——
// 看着就是「转折处一坨」；半透明的笔还会在每一段接缝处压出一道深印。
// 一次算完整条轮廓、一次 fill，整笔只有一个边界，粗细怎么变都不会鼓包。
//
// 两条边界：
//  1) 只用采样点算，位置一律不动 —— 橡皮命中判定、导出 PDF 都还看原来那串点，互不影响；
//  2) 拐弯处的法线取前后两点的连线，不按角度往外「补尖」（miter）。宁可拐角略瘦一点，
//     也不让尖角戳出去 —— 补尖正是鼓包的另一个来源。
import type { Sample } from "./stroke";

export interface Vec {
  x: number;
  y: number;
}

/** 两头的半圆取几段：半径只有几像素，6 段已经看不出折线。 */
const CAP_STEPS = 6;

/** 单个采样点（点一下）画成一个圆。 */
function dot(c: Sample): Vec[] {
  const r = Math.max(0.2, c.w / 2);
  const out: Vec[] = [];
  for (let k = 0; k < CAP_STEPS * 2; k++) {
    const a = (Math.PI * k) / CAP_STEPS;
    out.push({ x: c.x + Math.cos(a) * r, y: c.y + Math.sin(a) * r });
  }
  return out;
}

/** 从 from 这点绕 center 转到对面去，中途要经过 travel 这个方向。 */
function sweep(center: Vec, r: number, from: Vec, travel: number): Vec[] {
  const a0 = Math.atan2(from.y - center.y, from.x - center.x);
  let delta = travel - a0;
  while (delta > Math.PI) delta -= Math.PI * 2;
  while (delta <= -Math.PI) delta += Math.PI * 2;
  const dir = delta >= 0 ? 1 : -1;
  const out: Vec[] = [];
  for (let k = 1; k < CAP_STEPS; k++) {
    const a = a0 + dir * Math.PI * (k / CAP_STEPS);
    out.push({ x: center.x + Math.cos(a) * r, y: center.y + Math.sin(a) * r });
  }
  return out;
}

/**
 * 整笔的轮廓多边形（页面坐标）。调用方 moveTo 第一点、逐个 lineTo、closePath、fill。
 * cap 跟画笔的笔尖一致：圆头收圆，平头/斜头直接切平。
 */
export function outlinePoints(samples: Sample[], cap: "round" | "butt"): Vec[] {
  const n = samples.length;
  if (n === 0) return [];
  if (n === 1) return dot(samples[0]);

  const left: Vec[] = [];
  const right: Vec[] = [];
  for (let i = 0; i < n; i++) {
    const a = samples[Math.max(0, i - 1)];
    const b = samples[Math.min(n - 1, i + 1)];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy);
    // 退化成一点时随便给个法线，别算出 NaN。
    const nx = len < 1e-6 ? 0 : -dy / len;
    const ny = len < 1e-6 ? -1 : dx / len;
    const h = Math.max(0.1, samples[i].w / 2);
    left.push({ x: samples[i].x + nx * h, y: samples[i].y + ny * h });
    right.push({ x: samples[i].x - nx * h, y: samples[i].y - ny * h });
  }

  const out: Vec[] = left.slice();
  if (cap === "round") {
    const end = samples[n - 1];
    const prev = samples[n - 2];
    const travel = Math.atan2(end.y - prev.y, end.x - prev.x);
    out.push(...sweep(end, Math.max(0.1, end.w / 2), left[n - 1], travel));
  }
  for (let i = n - 1; i >= 0; i--) out.push(right[i]);
  if (cap === "round") {
    const start = samples[0];
    const next = samples[1];
    // 起笔这一端要往回绕，方向取「进来的方向的反向」。
    const back = Math.atan2(start.y - next.y, start.x - next.x);
    out.push(...sweep(start, Math.max(0.1, start.w / 2), right[0], back));
  }
  return out;
}

/** 把轮廓填到画布上。lineWidth / strokeStyle 都不用设，只认一个 fillStyle。 */
export function fillOutline(
  ctx: CanvasRenderingContext2D,
  samples: Sample[],
  cap: "round" | "butt",
): void {
  const pts = outlinePoints(samples, cap);
  if (pts.length < 3) return;
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
  ctx.closePath();
  ctx.fill();
}
