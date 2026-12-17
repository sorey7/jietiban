// 笔的颜色和粗细档位。从 store/doc.ts 拆出来，doc.ts 那个文件太长（三百行上限）。
// 只放常量，不放状态，谁都可以引。

/** 八个预设色，第一个是黑色：打开软件落笔就是黑的，红笔要自己去挑。 */
export const PEN_COLORS = [
  "#111827",
  "#4b5563",
  "#d92b2b",
  "#f97316",
  "#2563eb",
  "#16a34a",
  "#7c3aed",
  "#ffffff",
];

export const PEN_WIDTHS = [1.2, 2.2, 3.4, 5];
export const HIGHLIGHTER_WIDTHS = [8, 14, 22];
export const HIGHLIGHTER_COLORS = ["#ffe24d", "#8ef0a8", "#9bd6ff", "#ffb3d9"];
