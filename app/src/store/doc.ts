// 正在编辑的这份文档：笔迹、当前页、缩放、工具，都在这里。
// 撤销栈单独放一个对象，不进 React 状态。
import { create } from "zustand";
import { History } from "../ink/history";
import type { Command } from "../ink/history";
import type { InkBook, PageBox, Stroke, StrokeLineStyle } from "../ink/types";
import { displayedSize, rawSizeFromDisplayed, type Rotation } from "../ink/coords";
import type { ObjBook } from "../objects/types";
import { HIGHLIGHTER_COLORS, HIGHLIGHTER_WIDTHS, PEN_COLORS, PEN_WIDTHS } from "./palette";
import { clampPage, applySavedRotations, normalizeOrder, planMove, toInkBook } from "./pagedata";
import { cleanAliases, cleanRots, resolvePhys, type AliasMap, type RotMap } from "./vpages";
import { makeInkActions } from "./inkactions";
import { makePageActions } from "./pageactions";
import { makeDeleteAction } from "./pagedelete";
import { makeInsertAction } from "./pageinsert";
import type { InsertSpec } from "./insertSpec";
import { useLibrary } from "./library";
export { newStroke } from "./inkactions";

/** 新建一笔的初始数据在 store/inkactions.ts 里，这里只是转发一下，老的引用不用改。 */

export type Tool =
  | "pen" | "highlighter" | "eraser" | "select" | "lasso"
  | "text" | "note" | "callout" | "shape" | "image" | "mark" | "stamp";

/**
 * 这些工具不是画画，是在页上摆批注对象；事件交给 useObjectInput。
 * **套索不在这里**（S37）：它改的是手写笔迹，走自己那一层（ui/LassoLayer.tsx），
 * 和「插入 → 选择」管的对象是两件事，不许合并。
 */
export const OBJECT_TOOLS: Tool[] = ["select", "text", "note", "callout", "shape", "image", "mark", "stamp"];

export type ViewMode = "scroll" | "single" | "double";
export type FitMode = "width" | "page" | "free";

export { HIGHLIGHTER_COLORS, HIGHLIGHTER_WIDTHS, PEN_COLORS, PEN_WIDTHS } from "./palette";

export const history = new History();

export interface DocState {
  id: string | null;
  title: string;
  pageCount: number;
  sizes: PageBox[];
  rotations: Rotation[];
  /**
   * 屏幕上第几张 = 原件里的第几页。默认是 0,1,2…（一样）；
   * 删页、拖动调序改的就是这个数组。
   * 笔迹和批注一律按「原件页号」存，所以页面被挪动时字跟着页走，不会留在原位。
   */
  pageOrder: number[];
  /**
   * 复制出来的页（负数页键）借的是原件里的第几页。
   * 复制页不重写 PDF（25MB 要 33 秒），题面直接借用原件那一页，笔迹与批注各记在负数页键上。
   * 见 store/vpages.ts 与 _验收/方案_复制页虚拟页.md。
   */
  aliases: AliasMap;
  /** 复制出来的页自己的方向（原件页的方向仍在 rotations 里，两边互不影响）。 */
  vRots: RotMap;
  currentPage: number;
  /**
   * 打开/换页以后，画面有没有真的滚到那一页。
   * 没对齐之前不收落笔——宁可丢掉这一笔，也不许写到别的页上去。
   */
  viewReady: boolean;
  /** 换过页序/删过页就加一，让画布重新摆一次。 */
  layoutTick: number;
  zoom: number;
  fitMode: FitMode;
  viewMode: ViewMode;
  tool: Tool;
  /** 上一个工具：多边形画完要切回「进入形状工具之前」的那个笔刷。 */
  prevTool: Tool;
  color: string;
  width: number;
  /** 当前这支笔的不透明度（铅笔盒条目带过来的，0.05~1）。 */
  opacity: number;
  highlighterColor: string;
  highlighterWidth: number;
  /** 下一笔的线型（S29）：实线/虚线/波浪/删除线。只影响之后画的笔，不写进文档数据。 */
  lineStyle: StrokeLineStyle;
  ink: InkBook;
  /** 这一份文档的批注对象：文本框、便签、引线、形状、图片、文字高亮。 */
  objects: ObjBook;
  /** 当前选中的对象；选中了才显示缩放手柄。 */
  selected: { page: number; id: string } | null;
  revision: number;
  pointer: { x: number; y: number } | null;
  lastSavedAt: number | null;
  dirty: number;
  /**
   * 盘上那份 PDF 里的笔记是不是落后了（自动保存只写资料库副本，没写进 PDF）。
   * 关文件、关窗口时问「要不要保存」就认这个。
   */
  fileDirty: boolean;
  historyTick: number;
  load: (init: {
    id: string;
    title: string;
    sizes: PageBox[];
    rotations: Rotation[];
    ink: InkBook;
    objects?: ObjBook;
    viewMode: ViewMode;
    lastPage: number;
    pageOrder?: number[];
    /** 复制出来的页：负数页键 → 借用的原件页号（没有就是空）。 */
    aliases?: AliasMap;
    /** 复制出来的页各自的方向（读盘时可能是任意数，load 里按 cleanRots 收）。 */
    vRots?: Record<number, number>;
  }) => void;
  close: () => void;
  setCurrentPage: (page: number) => void;
  /** 画面有没有真的摆到当前页上（摆好之前不收落笔）。 */
  setViewReady: (ready: boolean) => void;  /** 第几张（0 开始）对应原件里的第几页。 */
  pageKeyAt: (display: number) => number;
  /**
   * 这个页键真正要从 PDF 里取第几页（0 开始）。
   * 原件页就是它自己；复制出来的页顺着 aliases 找到借的那一页。
   */
  physOf: (key: number) => number;
  /** 这一页在屏幕上占多大（复制出来的页按原件页的原始尺寸 + 本页角度算）。 */
  sizeOfKey: (key: number) => PageBox | undefined;
  /** 这一页在屏幕上要显示成多少度（复制出来的页读它自己那本）。 */
  rotOfKey: (key: number) => Rotation;
  /** 删掉屏幕上的第 display 张（0 开始）。只剩一张时什么都不做。 */
  removePageAt: (display: number) => void;
  /** 把第 from 张挪到 to 的位置（都 0 开始）。 */
  movePage: (from: number, to: number) => void;
  /** 把屏幕上第 display 张顺时针转 90°，纸和笔迹一起转（进撤销栈，label「旋转页」）。 */
  rotatePageAt: (display: number) => void;
  /** 复制屏幕上第 display 张，插在它后面并跳过去（进撤销栈，label「复制页」）。返回新的第几页（1 开始）。 */
  duplicatePageAt: (display: number) => Promise<number | null>;
  /**
   * 在第 displayAt 张之前插入若干张空白页（0 = 最前面，pageCount = 末尾）。
   * 后面的页键整体后移，笔迹/批注跟着页走；一次性只记一条撤销。
   * 返回第一张新页的页码（1 开始），失败返回 null。
   */
  insertBlankPages: (target: { displayAt: number; count: number; spec: InsertSpec }) => Promise<number | null>;
  setZoom: (percent: number, fit?: FitMode) => void;
  setViewMode: (mode: ViewMode) => void;
  setTool: (tool: Tool) => void;
  setColor: (color: string) => void;
  setWidth: (width: number) => void;
  /** 铅笔盒里调透明度会走这里；0.05~1 之外的值会被夹回去。 */
  setOpacity: (opacity: number) => void;
  setPointer: (p: { x: number; y: number } | null) => void;
  /** 换下一笔的线型（S29）。 */
  setLineStyle: (line: StrokeLineStyle) => void;
  /** 改已经画好的一笔（S29：线型、颜色）。记一条撤销，label 就是撤销栈里那一行。 */
  restyleStroke: (page: number, id: string, patch: Partial<Stroke>, label?: string) => boolean;
  strokesOf: (page: number) => Stroke[];
  /** 落下一笔。返回它压进撤销栈的那条命令，抬笔后的自动拉直要折进这条命令里。 */
  addStroke: (page: number, stroke: Stroke) => Command;
  /** 擦除时不记撤销，一次手势只留一条撤销记录。 */
  applyErase: (page: number, x: number, y: number, radius: number, mode: "whole" | "partial") => boolean;
  commitErase: (page: number, before: Stroke[]) => void;
  undo: () => void;
  redo: () => void;
  clearPageInk: (page: number) => void;
  /**
   * 一笔写完停住以后调用：本身接近直线就换成两点直线。
   * 传了 cmd（那一笔的撤销命令）就折进它自己那一步，不新增一步——撤销一次整条线消失；
   * 没传（或那条命令已经不在栈上）才退回「拉直」单独记一步的旧做法。
   * 返回 true 表示真的拉直了，验收时用这个数字。
   */
  tryStraighten: (page: number, id: string, bulge?: number, cmd?: Command) => boolean;
  markSaved: () => void;
  /** 库副本更新了，但 PDF 文件还没写：记一笔「PDF 里的笔记落后了」。 */
  markFileDirty: () => void;
  /** 笔记已经写进 PDF 文件了。 */
  markFileSaved: () => void;
}

export const useDoc = create<DocState>((set, get) => {
  const applyPage = (page: number, strokes: Stroke[]) => {
    set((s) => ({
      ink: { ...s.ink, [page]: strokes },
      revision: s.revision + 1,
      dirty: s.dirty + 1,
    }));
  };

  /** 记一条可撤销的页序变更，并顺手把「正在改的画面」标记出来。 */
  const applyOrder = (order: number[], page: number) =>
    set((s) => ({
      pageOrder: order,
      pageCount: order.length,
      currentPage: clampPage(page, order.length),
      viewReady: false,
      layoutTick: s.layoutTick + 1,
      dirty: s.dirty + 1,
      revision: s.revision + 1,
    }));

  const pushHistory = (label: string, undo: () => void, redo: () => void) => {
    const cmd = { label, undo, redo };
    history.push(cmd);
    set((s) => ({ historyTick: s.historyTick + 1 }));
    return cmd;
  };

  return {
    id: null,
    title: "",
    pageCount: 0,
    sizes: [],
    rotations: [],
    pageOrder: [],
    aliases: {},
    vRots: {},
    currentPage: 1,
    viewReady: true,
    layoutTick: 0,
    zoom: 100,
    fitMode: "width",
    viewMode: "scroll",
    tool: "pen",
    prevTool: "pen",
    color: PEN_COLORS[0],
    width: PEN_WIDTHS[1],
    opacity: 1,
    highlighterColor: HIGHLIGHTER_COLORS[0],
    highlighterWidth: HIGHLIGHTER_WIDTHS[1],
    lineStyle: "solid",
    ink: {},
    objects: {},
    selected: null,
    revision: 0,
    pointer: null,
    lastSavedAt: null,
    dirty: 0,
    fileDirty: false,
    historyTick: 0,

    load: (init) => {
      // 换文档不保留撤销记录；同时把这条栈认给这份文档（S28-实现2），
      // 认了主人以后，万一别的文档的命令混进来，undo 会直接拒绝而不是贴错页面。
      history.begin(init.id);
      // 复制出来的页：只留借用的页确实存在的那几条，坏一条不影响整份文档。
      const aliases = cleanAliases(init.aliases, init.sizes.length);
      const vRots = cleanRots(init.vRots);
      const order = normalizeOrder(init.pageOrder, init.sizes.length, aliases);
      // 转过 90° 的页：角度记在 library.json 里，重开时把纸和笔迹的尺寸摆回转完的样子。
      const saved = useLibrary.getState().entries.find((e) => e.id === init.id)?.rotations;
      const turned = applySavedRotations(init.sizes, init.rotations, saved);
      set((s) => ({
        id: init.id,
        title: init.title,
        pageCount: order.length,
        sizes: turned.sizes,
        rotations: turned.rotations,
        pageOrder: order,
        aliases,
        vRots,
        ink: toInkBook(init.ink),
        objects: init.objects ?? {},
        selected: null,
        viewMode: init.viewMode,
        currentPage: Math.min(Math.max(1, init.lastPage), Math.max(1, order.length)),
        // 画面还没滚到那一页，先不收落笔。
        viewReady: false,
        layoutTick: s.layoutTick + 1,
        revision: 0,
        dirty: 0,
        fileDirty: false,
        lastSavedAt: null,
        historyTick: 0,
        pointer: null,
      }));
    },

    close: () => {
      // 没有文档了，栈也不归谁：清空并把主人置空。
      history.begin(null);
      set((s) => ({
        id: null,
        title: "",
        pageCount: 0,
        sizes: [],
        rotations: [],
        pageOrder: [],
        aliases: {},
        vRots: {},
        ink: {},
        objects: {},
        selected: null,
        currentPage: 1,
        viewReady: true,
        layoutTick: s.layoutTick + 1,
        revision: 0,
        dirty: 0,
        fileDirty: false,
        lastSavedAt: null,
        pointer: null,
        historyTick: 0,
      }));
    },

    pageKeyAt: (display) => {
      const order = get().pageOrder;
      return order[display] ?? display;
    },

    physOf: (key) => resolvePhys(get().aliases, key),

    sizeOfKey: (key) => {
      const s = get();
      const phys = resolvePhys(s.aliases, key);
      const box = s.sizes[phys];
      if (!box || key >= 0) return box;
      // 复制出来的页：原件页的原始尺寸不动，只按它自己转的角度换算显示宽高。
      const baseRot = s.rotations[phys] ?? 0;
      const rot = s.vRots[key] ?? baseRot;
      if (rot === baseRot) return box;
      const raw = rawSizeFromDisplayed(box.width, box.height, baseRot);
      const shown = displayedSize(raw.width, raw.height, rot);
      return { width: shown.width, height: shown.height };
    },

    rotOfKey: (key) => {
      const s = get();
      if (key >= 0) return s.rotations[key] ?? 0;
      return s.vRots[key] ?? s.rotations[resolvePhys(s.aliases, key)] ?? 0;
    },

    setViewReady: (ready) => {
      if (get().viewReady === ready) return;
      set({ viewReady: ready });
    },

    movePage: (from, to) => {
      const before = get().pageOrder;
      const beforePage = get().currentPage;
      const plan = planMove(before, from, to, beforePage);
      if (!plan) return;
      applyOrder(plan.order, plan.page);
      pushHistory(
        "调整页序",
        () => applyOrder(before, beforePage),
        () => applyOrder(plan.order, plan.page),
      );
    },

    setCurrentPage: (page) =>
      set((s) => ({ currentPage: Math.min(Math.max(1, page), Math.max(1, s.pageCount)) })),

    setZoom: (percent, fit = "free") =>
      set({ zoom: Math.min(400, Math.max(20, Math.round(percent))), fitMode: fit }),

    setViewMode: (mode) => set({ viewMode: mode }),
    setTool: (tool) =>
      set((s) => ({ tool, prevTool: s.tool === tool ? s.prevTool : s.tool })),
    setColor: (color) => set({ color }),
    setWidth: (width) => set({ width }),
    setOpacity: (opacity) => set({ opacity: Math.min(1, Math.max(0.05, opacity)) }),
    setPointer: (p) => set({ pointer: p }),
    setLineStyle: (line) => set({ lineStyle: line }),

    strokesOf: (page) => get().ink[page] ?? [],

    ...makeInkActions({ get, set, applyPage, pushHistory, history }),
    ...makePageActions({ get, set, pushHistory }),
    ...makeDeleteAction({ get, set, pushHistory }),
    ...makeInsertAction({ get, set, pushHistory }),

    markSaved: () => set({ lastSavedAt: Date.now(), dirty: 0 }),
    markFileDirty: () => {
      if (!get().fileDirty) set({ fileDirty: true });
    },
    markFileSaved: () => set({ fileDirty: false, dirty: 0, lastSavedAt: Date.now() }),
  };
});
