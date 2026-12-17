// 界面里那几块「浮在上面」的东西开没开：导航面板、缩略图面板、诊断信息、书签起名、打印、正在编辑的批注。
// 放成一个很小的 store，是为了让快捷键（Ctrl 加 D）不用层层传函数也能叫开对话框。
import { create } from "zustand";
import { endFavHover } from "./favHover";

export type NavTab = "none" | "bookmark" | "outline" | "search";

/** 右键菜单指向谁（插33）：对象（7 类批注）或手写笔迹，按页 + id 定位。 */
export interface ObjMenuTarget {
  page: number;
  kind: "object" | "stroke";
  id: string;
}

/**
 * 直尺（S27）。一件纯屏幕上的辅助工具：只影响「落笔落在哪里」，
 * 不进墨迹、不进撤销栈、不写进 笔迹.json、也不出现在导出的 PDF 里。
 * 位置用「锚定页的点坐标」记，所以缩放、调页序、换视图模式都不会让它跑偏。
 */
export interface RulerState {
  on: boolean;
  /** 锚在哪一页（原件页号）。 */
  pageKey: number;
  /** 尺边中点，该页的点坐标。 */
  xPt: number;
  yPt: number;
  /** 顺时针为正，度。0 = 水平。 */
  angle: number;
  /** 尺长（点）。 */
  lenPt: number;
}

interface UiState {
  tab: NavTab;
  /** 诊断信息面板（笔数、坐标这些）。默认收起，从「⋯」里叫出来。 */
  diagOpen: boolean;
  /** 铅笔栏上方那块页面缩略图面板，点 ▦ 或「⋯」里的「缩略图」开关。 */
  thumbOpen: boolean;
  /** 正在给哪一页起书签名；null 表示对话框关着。 */
  bookmarkPage: number | null;
  printOpen: boolean;
  /** 导出对话框（只导写过字的页、压缩图片、导出图片、导出清单都在里面）。 */
  exportOpen: boolean;
  /** 正在用输入框改文字的那个批注对象的 id。 */
  editingId: string | null;
  /** 「文档工具」：合并 / 拆分 / 提取。 */
  docToolsOpen: boolean;
  /** 标注收藏夹。 */
  favoritesOpen: boolean;
  /** 历史版本（每次保存抄一版，改错了整份退回去）。 */
  historyOpen: boolean;
  /** 批量粘贴面板。 */
  batchOpen: boolean;
  /**
   * 右键点一条批注或一笔手写时冒出来的小菜单（屏幕坐标）；null 表示关着。
   * 插33：带上显式目标 `target`（哪一页、对象还是笔迹、id），
   * 菜单不再靠 `selected` 判空（非选择工具下不切选中、也不触发 InkProps 清 inkSel）。
   */
  objMenu: { x: number; y: number; target?: ObjMenuTarget } | null;
  /**
   * 右键点纸面（不是批注）时冒出来的页面菜单（S35）：复制这一页、转 90°。
   * 带 `display` 是因为它作用于「哪一张」，而菜单本身挂在窗口顶层。
   */
  pageMenu: { x: number; y: number; display: number } | null;
  /** 关窗口时笔记还没写进 PDF，弹出来问一句。 */
  askSaveOpen: boolean;
  /** 直尺：屏幕辅助线（S27）。 */
  ruler: RulerState;
  setRuler: (patch: Partial<RulerState>) => void;
  /**
   * 选中的那一笔（S29：改线型、改颜色用）。只放界面 store：
   * 选中状态不进文档数据、不进 `笔迹.json`、不进撤销栈。
   */
  inkSel: { page: number; id: string } | null;
  selectInk: (page: number | null, id: string | null) => void;
  /**
   * 套索圈中的一片笔迹（S37）。与上面的 `inkSel` **互斥**：
   * 圈选一片时把单条的选中清掉，单点一笔时把这一片清掉 ——
   * 两块属性条不能同时压在左下角（和批注/笔迹那对的老规矩一样）。
   * 只放界面 store：选中状态不进文档数据、不进 `笔迹.json`、不进撤销栈。
   */
  inkGroup: { page: number; ids: string[] } | null;
  selectInkGroup: (page: number | null, ids: string[] | null) => void;
  /**
   * 套索同时圈中的**形状**（插21）：批注对象的 id 列表。
   * 和 `inkGroup` **可以同时存在**（圈住一片笔迹 + 一个矩形时两个都非空，选中框取并集）；
   * 和 `useDoc.selected`（「选择」工具的单选）互斥 —— 套索选中时会把单选清掉。
   * 同样只放界面 store：不进文档数据、不进 `笔迹.json`、不进撤销栈。
   */
  objGroup: { page: number; ids: string[] } | null;
  selectObjGroup: (page: number | null, ids: string[] | null) => void;
  /** 套索抬手：笔迹组与形状组一起落定（同一次手势算一次选中，别分两次 set 引起两帧重画）。 */
  selectLasso: (page: number | null, inkIds: string[] | null, objIds: string[] | null) => void;
  /** 关标签时也要问同一个问题：非 null 表示「问的是关这个标签」，null 表示关窗口。 */
  closeTabId: string | null;
  askSaveBeforeClose: () => void;
  askCloseTab: (id: string) => void;
  dismissAskSave: () => void;
  openTab: (tab: NavTab) => void;
  toggleTab: (tab: NavTab) => void;
  toggleDiag: () => void;
  toggleThumb: () => void;
  closeThumb: () => void;
  askBookmarkName: (page: number) => void;
  dismissBookmarkName: () => void;
  openPrint: () => void;
  closePrint: () => void;
  openExport: () => void;
  closeExport: () => void;
  openDocTools: () => void;
  closeDocTools: () => void;
  openFavorites: () => void;
  closeFavorites: () => void;
  openHistory: () => void;
  closeHistory: () => void;
  openBatch: () => void;
  closeBatch: () => void;
  openObjMenu: (at: { x: number; y: number; target?: ObjMenuTarget }) => void;
  closeObjMenu: () => void;
  openPageMenu: (at: { x: number; y: number; display: number }) => void;
  closePageMenu: () => void;
  setEditing: (id: string | null) => void;
}

export const useUi = create<UiState>((set, get) => ({
  tab: "none",
  diagOpen: false,
  thumbOpen: false,
  bookmarkPage: null,
  printOpen: false,
  exportOpen: false,
  editingId: null,
  docToolsOpen: false,
  favoritesOpen: false,
  historyOpen: false,
  batchOpen: false,
  objMenu: null,
  pageMenu: null,
  askSaveOpen: false,
  ruler: { on: false, pageKey: 0, xPt: 0, yPt: 0, angle: 0, lenPt: 0 },
  inkSel: null,
  inkGroup: null,
  objGroup: null,
  closeTabId: null,

  openTab: (tab) => set({ tab }),
  toggleTab: (tab) => set({ tab: get().tab === tab ? "none" : tab }),
  toggleDiag: () => set({ diagOpen: !get().diagOpen }),
  toggleThumb: () => set({ thumbOpen: !get().thumbOpen }),
  closeThumb: () => set({ thumbOpen: false }),
  askBookmarkName: (page) => set({ bookmarkPage: page }),
  dismissBookmarkName: () => set({ bookmarkPage: null }),
  openPrint: () => set({ printOpen: true }),
  closePrint: () => set({ printOpen: false }),
  openExport: () => set({ exportOpen: true }),
  closeExport: () => set({ exportOpen: false }),
  openDocTools: () => set({ docToolsOpen: true }),
  closeDocTools: () => set({ docToolsOpen: false }),
  openFavorites: () => {
    // 打开收藏夹弹窗就收起笔尖悬着的幽灵（插32：打开别的浮层也退出悬停）。
    endFavHover();
    set({ favoritesOpen: true });
  },
  closeFavorites: () => set({ favoritesOpen: false }),
  openHistory: () => set({ historyOpen: true }),
  closeHistory: () => set({ historyOpen: false }),
  openBatch: () => set({ batchOpen: true }),
  closeBatch: () => set({ batchOpen: false }),
  openObjMenu: (at) => set({ objMenu: at }),
  closeObjMenu: () => set({ objMenu: null }),
  openPageMenu: (at) => set({ pageMenu: at }),
  closePageMenu: () => set({ pageMenu: null }),
  askSaveBeforeClose: () => set({ askSaveOpen: true, closeTabId: null }),
  askCloseTab: (id) => set({ askSaveOpen: true, closeTabId: id }),
  dismissAskSave: () => set({ askSaveOpen: false, closeTabId: null }),
  setEditing: (editingId) => set({ editingId }),
  setRuler: (patch) => set((s) => ({ ruler: { ...s.ruler, ...patch } })),
  selectInk: (page, id) =>
    set({ inkSel: id !== null && page !== null ? { page, id } : null, inkGroup: null, objGroup: null }),
  selectInkGroup: (page, ids) =>
    set({
      inkGroup: page !== null && ids !== null && ids.length > 0 ? { page, ids } : null,
      objGroup: null,
      inkSel: null,
    }),
  selectObjGroup: (page, ids) =>
    set({
      objGroup: page !== null && ids !== null && ids.length > 0 ? { page, ids } : null,
      inkGroup: null,
      inkSel: null,
    }),
  selectLasso: (page, inkIds, objIds) =>
    set({
      inkGroup: page !== null && inkIds !== null && inkIds.length > 0 ? { page, ids: inkIds } : null,
      objGroup: page !== null && objIds !== null && objIds.length > 0 ? { page, ids: objIds } : null,
      inkSel: null,
    }),
}));
