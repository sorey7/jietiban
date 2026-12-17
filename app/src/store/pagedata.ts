// 页码这一层的纯计算：页序表、删页、调序、把存下来的笔迹整理成书。
// 不碰 React、不碰撤销栈，所以能单独测，也让 store/doc.ts 不至于太长。
import { displayedSize, rawSizeFromDisplayed, type Rotation } from "../ink/coords";
import type { InkBook, PageBox, Stroke } from "../ink/types";

/** 把页码夹在 1…count 之间。 */
export function clampPage(page: number, count: number): number {
  return Math.min(Math.max(1, page), Math.max(1, count));
}

/**
 * 存下来的页序能不能用：原件页得在 0…页数-1 之间、不重复；
 * 复制出来的页（负数页键）必须真的在 `aliases` 里、借的页也确实存在。
 * 删过页的话长度会比原 PDF 少，这是正常的（少一页），不能当成坏数据扔掉。
 * 任何一条对不上就整份退回 identity —— 宁可少几页排布，也不许串页。
 */
export function normalizeOrder(
  saved: number[] | undefined,
  total: number,
  aliases?: Record<number, number>,
): number[] {
  const identity = Array.from({ length: total }, (_box, index) => index);
  if (!saved || saved.length === 0) return identity;
  const seen = new Set<number>();
  for (const key of saved) {
    if (!Number.isInteger(key) || seen.has(key)) return identity;
    if (key >= 0) {
      if (key >= total) return identity;
    } else {
      const target = aliases?.[key];
      if (!Number.isInteger(target) || (target as number) < 0 || (target as number) >= total) return identity;
    }
    seen.add(key);
  }
  return saved.slice();
}

/**
 * 屏幕上第 display 张（1 开始）是原件里的第几页（1 开始）。
 * 与 `doc.pageKeyAt` 同一套约定（都认 `pageOrder`），只是这里给 1 开始的页码。
 */
export function originalOfDisplay(order: number[], display: number): number {
  const key = order[display - 1];
  return (Number.isInteger(key) ? key : display - 1) + 1;
}

/**
 * 原件第几页（1 开始）现在摆在屏幕上第几张（1 开始）。
 * 书签和大纲存的是原件页号，跳页前必须过这一步；这一页被删掉了就返回 null。
 */
export function displayOfOriginal(order: number[], originalPage: number): number | null {
  const at = order.indexOf(originalPage - 1);
  return at < 0 ? null : at + 1;
}

export interface OrderPlan {
  order: number[];
  /** 改完以后停在第几页（1 开始）。 */
  page: number;
}

/** 删掉屏幕上第 display 张（0 开始）。只剩一张时返回 null。 */
export function planRemove(order: number[], display: number, currentPage: number): OrderPlan | null {
  if (order.length <= 1 || display < 0 || display >= order.length) return null;
  const next = order.filter((_key, index) => index !== display);
  let page = currentPage;
  if (display + 1 < currentPage) page = currentPage - 1;
  else if (display + 1 === currentPage) page = Math.min(currentPage, next.length);
  return { order: next, page: clampPage(page, next.length) };
}

/** 把第 from 张挪到第 to 个位置（都从 0 开始）。 */
export function planMove(
  order: number[],
  from: number,
  to: number,
  currentPage: number,
): OrderPlan | null {
  if (from < 0 || from >= order.length) return null;
  const target = Math.min(Math.max(0, to), order.length - 1);
  if (from === target) return null;
  const next = order.slice();
  const [moving] = next.splice(from, 1);
  next.splice(target, 0, moving);
  // 当前页跟着「自己那张纸」走，不跟位置走。
  const currentKey = order[currentPage - 1];
  const at = next.indexOf(currentKey);
  return { order: next, page: clampPage(at < 0 ? currentPage : at + 1, next.length) };
}

/**
 * 哪些页算「写过字」：有笔迹，或者有批注对象。
 * 返回屏幕上的第几页（1 开始），按页序排好。只导写过字的页时用这个数。
 */
export function inkedPages(
  order: number[],
  ink: Record<number, Stroke[]>,
  objects: Record<number, unknown[]>,
): number[] {
  const out: number[] = [];
  order.forEach((key, index) => {
    const hasInk = (ink[key] ?? []).length > 0;
    const hasObj = (objects[key] ?? []).length > 0;
    if (hasInk || hasObj) out.push(index + 1);
  });
  return out;
}

/**
 * 存下来的每页旋转（library.json 里一页一个角度）盖回去。
 * 笔迹是按「转完以后的方向」存的，所以这里只需要把角度和显示尺寸换过来，笔迹一个点都不动。
 */
export function applySavedRotations(
  sizes: PageBox[],
  rotations: Rotation[],
  saved: number[] | undefined,
): { sizes: PageBox[]; rotations: Rotation[] } {
  if (!saved || saved.length === 0) return { sizes, rotations };
  const nextSizes = sizes.slice();
  const nextRotations = rotations.slice();
  for (let key = 0; key < sizes.length; key++) {
    const angle = saved[key];
    if (angle !== 0 && angle !== 90 && angle !== 180 && angle !== 270) continue;
    const before = (rotations[key] ?? 0) as Rotation;
    if (angle === before) continue;
    const box = sizes[key];
    if (!box) continue;
    const raw = rawSizeFromDisplayed(box.width, box.height, before);
    const shown = displayedSize(raw.width, raw.height, angle as Rotation);
    nextSizes[key] = { width: shown.width, height: shown.height };
    nextRotations[key] = angle as Rotation;
  }
  return { sizes: nextSizes, rotations: nextRotations };
}

/** 存下来的笔迹：丢掉坏数据，留下真正有点的笔画。 */
export function toInkBook(pages: Record<string, unknown> | null | undefined): InkBook {
  const out: InkBook = {};
  if (!pages) return out;
  for (const [key, value] of Object.entries(pages)) {
    const index = Number(key);
    if (!Number.isFinite(index) || !Array.isArray(value)) continue;
    out[index] = value.filter(
      (s): s is Stroke =>
        Boolean(s) && Array.isArray((s as Stroke).points) && (s as Stroke).points.length > 0,
    );
  }
  return out;
}
