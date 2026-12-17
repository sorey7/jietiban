// 笔尖形状：圆头 / 斜头 / 平头。只管「笔画的横截面和两头」，
// 粗细随压力怎么变是 ink/tip.ts 的事，两边分开，互不干扰。
//
// 屏幕（ink/stroke.ts 的 drawStroke）、PNG（export/pagePng.ts）、PDF（pdf/export.ts）
// 都从这里取同一份判定，所以屏幕上什么形状，纸上就是什么形状。
// 老笔迹没有 nib 字段，一律按圆头算 —— 打开旧卷子一个像素都不会变。
import type { Sample } from "./stroke";

export type NibShape = "round" | "chisel" | "flat";

/** 参数面板上三选一（顺序就是画出来的顺序）。 */
export const NIB_SHAPES: { id: NibShape; label: string; note: string }[] = [
  { id: "round", label: "圆头", note: "两头是圆的，写字最顺，和以前一样" },
  { id: "chisel", label: "斜头", note: "像美术钢笔：横向细、竖向粗" },
  { id: "flat", label: "平头", note: "像马克笔：两头齐平，等宽" },
];

export function isNibShape(value: unknown): value is NibShape {
  return value === "round" || value === "chisel" || value === "flat";
}

/** 这一笔用什么接头：圆头是 round（圆的），斜头和平头都是 butt（齐头）。 */
export function nibCap(stroke: { nib?: NibShape; tool?: string }): "round" | "butt" {
  if (stroke.tool === "highlighter") return "butt";
  return stroke.nib === "chisel" || stroke.nib === "flat" ? "butt" : "round";
}

/**
 * 斜头：按笔画方向调制粗细。
 * 笔尖是一条固定朝向的「扁刃」，横向走笔时纸面上只有刃口那一线（细），
 * 竖向走笔时刃口整个压下去（粗）。和书法笔尖不同的是不收笔锋 —— 斜头是齐头。
 * 直接在采样点串上改粗细，位置不动，所以屏幕、PNG、PDF 还是同一串点。
 */
export function shapeChisel(samples: Sample[]): void {
  const n = samples.length;
  if (n < 2) return;
  for (let i = 0; i < n; i++) {
    const a = samples[Math.max(0, i - 1)];
    const b = samples[Math.min(n - 1, i + 1)];
    const dx = Math.abs(b.x - a.x);
    const dy = Math.abs(b.y - a.y);
    const len = Math.hypot(dx, dy);
    // 纯竖向 → 1（全宽），纯横向 → 0.28（只剩刃口那么细）。
    const vertical = len < 1e-6 ? 0.75 : dy / len;
    const gain = 0.28 + 0.72 * vertical;
    samples[i].w = Math.max(0.15, samples[i].w * gain);
  }
}
