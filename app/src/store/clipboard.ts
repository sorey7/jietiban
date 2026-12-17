// 复制 / 粘贴一条批注：Ctrl+C 复制选中的对象，Ctrl+V 贴到当前页，Shift 走「批量粘贴」。
// 批量粘贴整个算一条撤销命令（label「批量粘贴」），按一次 Ctrl+Z 全撤掉。
import { create } from "zustand";
import type { PageObject, Rect } from "../objects/types";
import { boundsOf } from "../objects/types";
import { makeId } from "../ink/geometry";
import { useDoc } from "./doc";
import { commitObjects } from "./objbatch";

/** 复制下来的那条（放普通变量里，不进 React 状态）。 */
let held: PageObject | null = null;

export type PasteMode = "keep" | "center";

export interface PasteHooks {
  onProgress?: (done: number, total: number) => void;
  isCancelled?: () => boolean;
}

interface ClipState {
  /** 现在有没有东西可贴（给「⋯」菜单决定要不要显示批量粘贴）。 */
  ready: boolean;
  name: string;
  sourcePage: number;
  /** 复制一条批注：不传 target = 读当前选中的那条（老行为）；传了 = 按 page+id 取（插33：非选择工具下右键菜单用）。 */
  copy: (target?: { page: number; id: string }) => boolean;
  clear: () => void;
  pasteHere: () => string | null;
  pasteMany: (pages: number[], mode: PasteMode, hooks?: PasteHooks) => Promise<number>;
  hasSomething: () => boolean;
}

/** 深拷一份，换个新的 id（同一份复制品贴到多页上，每页都是独立的）。 */
function cloneObject(obj: PageObject): PageObject {
  const fresh = { ...obj, id: makeId() } as PageObject;
  if (fresh.kind === "mark") return { ...fresh, rects: fresh.rects.map((r) => ({ ...r })) };
  if (fresh.kind === "callout") return { ...fresh, a: { ...fresh.a }, b: { ...fresh.b } };
  if (fresh.kind === "shape" && fresh.points) return { ...fresh, points: fresh.points.map((p) => ({ ...p })) };
  return fresh;
}

function describe(obj: PageObject): string {
  switch (obj.kind) {
    case "text":
    case "note":
    case "callout": {
      const text = obj.text.replace(/\s+/g, " ").trim();
      return `${obj.kind === "text" ? "文本框" : obj.kind === "note" ? "便签" : "引线"}「${text.slice(0, 8)}」`;
    }
    case "shape":
      return "形状";
    case "image":
      return "图片";
    case "mark":
      return obj.style === "underline" ? "文字下划线" : "文字高亮";
    default:
      return "标注";
  }
}

/** 把这一条挪到 pageBox 的正中间。 */
function centerIn(obj: PageObject, pageBox: { width: number; height: number }): PageObject {
  const box = boundsOf(obj);
  const target: Rect = {
    x: Math.round((pageBox.width - box.w) / 2),
    y: Math.round((pageBox.height - box.h) / 2),
    w: box.w,
    h: box.h,
  };
  if (obj.kind === "mark") {
    const dx = target.x - box.x;
    const dy = target.y - box.y;
    return { ...obj, rects: obj.rects.map((r) => ({ ...r, x: r.x + dx, y: r.y + dy })) };
  }
  if (obj.kind === "callout") {
    const dx = target.x - box.x;
    const dy = target.y - box.y;
    return { ...obj, a: { x: obj.a.x + dx, y: obj.a.y + dy }, b: { x: obj.b.x + dx, y: obj.b.y + dy } };
  }
  return { ...obj, ...target } as PageObject;
}

export const useClipboard = create<ClipState>((set) => ({
  ready: false,
  name: "",
  sourcePage: 0,

  hasSomething: () => held !== null,

  copy: (target) => {
    const doc = useDoc.getState();
    const pick = target ?? doc.selected;
    if (!pick) return false;
    const list = doc.objects[pick.page] ?? [];
    const found = list.find((one) => one.id === pick.id);
    if (!found) return false;
    held = cloneObject(found);
    set({ ready: true, name: describe(found), sourcePage: pick.page });
    return true;
  },

  clear: () => {
    held = null;
    set({ ready: false, name: "", sourcePage: 0 });
  },

  /** 贴到当前页，位置跟原来一样（原位粘贴），并选中它。 */
  pasteHere: () => {
    if (!held) return null;
    const doc = useDoc.getState();
    const page = doc.currentPage;
    // pageOrder 的下标是 0 开始，currentPage 是人看的页码（1 开始），这里差 1。
    const key = doc.pageKeyAt(page - 1);
    const copy = cloneObject(held);
    const before = doc.objects;
    const after = { ...before, [key]: [...(before[key] ?? []), copy] };
    commitObjects("粘贴", before, after, { page: key, id: copy.id });
    return describe(copy);
  },

  /** 一次贴到多页：整批只记一条撤销命令。取消时停在已经贴好的页数上。 */
  pasteMany: async (pages, mode, hooks) => {
    if (!held) return 0;
    const doc = useDoc.getState();
    const before = doc.objects;
    let book = before;
    let done = 0;
    for (const page of pages) {
      if (hooks?.isCancelled?.()) break;
      const key = doc.pageKeyAt(page - 1);
      const box = doc.sizeOfKey(key);
      if (!box) continue;
      const copy = cloneObject(held);
      const placed = mode === "center" ? centerIn(copy, box) : copy;
      book = { ...book, [key]: [...(book[key] ?? []), placed] };
      done += 1;
      hooks?.onProgress?.(done, pages.length);
      // 让界面有机会把进度画出来，也才有机会点「取消」。
      await Promise.resolve();
      if (done % 3 === 0) await new Promise((r) => setTimeout(r, 0));
    }
    if (done > 0) commitObjects("批量粘贴", before, book, null);
    return done;
  },
}));
