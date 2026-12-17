// 自动验收通道：让脚本能直接驱动这个程序，不是给用户用的功能。
//
// 为什么要有它：验收里最慢、最脆的部分全是「装成真人」——按 Ctrl+O 等系统
// 对话框、按屏幕坐标点笔、等渲染出像素。一个来回十几秒，而且某个按钮改个字
// 整条链就断（第八轮吃过：脚本找「关闭」，真按钮叫「关掉」，于是遮罩一直
// 挡着，判据全废）。这里把同样的动作变成函数调用：打开、落笔、保存、读状态。
//
// 它不提供界面上做不到的事，也不绕开任何检查——底下调的就是按钮最终会调的
// 那几个 store 动作。出错照旧抛异常，不吞。
import { useDoc, history } from "../store/doc";
import { requestCloseTab, useTabs } from "../store/tabs";
import { useUi, type RulerState } from "../store/ui";
import { useSettings } from "../store/settings";
import { useObjTool } from "../store/objTool";
import { useFeedback } from "../ui/feedback";
import { addObject, bakeObject } from "../store/objects";
import { makeId } from "../ink/geometry";
import { boxOfStrokes } from "../ink/lasso";
import { lastCross } from "../store/lasso";
import { useFavorites } from "../store/favorites";
import { useFavHover } from "../store/favHover";
import { groupStrokes, type FavStroke } from "../store/favshape";
import { stampDef, todayStamp } from "../objects/stamp";
import { boundsOf, STAMP_KINDS, type StampKind, type StampObj, type ShapeKind, type ShapeObj } from "../objects/types";
import { boxOfObjects, unionBox } from "../objects/lassoMove";
import { applyItem, isActive, newItem, saveItems, snapshotItems, type PenItem } from "../store/pens";
import { disableRuler, enableRuler } from "../ui/ruler";
import { saveNow, saveWithInk } from "../ui/useSave";
import {
  keepCount,
  listVersions,
  restoreVersion,
  snapshotTiming,
  snapshotVersion,
  versionDirOf,
} from "../pdf/versions";
import { docFilePath } from "../ui/useSave";
import { openFiles } from "../ui/useOpenDoc";
import { applyViewMode } from "../ui/viewMode";
import { filesFromPaths, joinPath, setIoDelay } from "../platform/files";
import { useLibrary } from "../store/library";
import { INSERT_DEFAULT } from "../store/insertSpec";
import { redoOnce, undoOnce } from "../ui/historyActions";
import { APP_VERSION } from "../version";
import type { Stroke, StrokeLineStyle } from "../ink/types";
import { cacheStats, resetCacheStats } from "../ink/strokeCache";
import { lineOf } from "../ink/linestyle";
import type { Tool } from "../store/doc";

export interface TestBridge {
  /** 当前版本号，验收报告里带上，免得测的是旧包。 */
  version: string;
  /** 直接打开一个路径（等价于「打开文件」选完它）。返回一句人话。 */
  open(path: string): Promise<string>;
  /** 在第 display 张（1 开始）落一笔，points 是页面坐标 [x,y] 数组。返回总笔数。 */
  draw(display: number, points: number[][]): number;
  /** 保存。默认「快存」（笔记写进 PDF 尾部）；mode 传 "ink" 走慢存，给 target 就不弹对话框。 */
  save(mode?: "fast" | "ink", target?: string): Promise<string>;
  /** 一眼看全：页数、当前页、缩放、有没有改动、笔迹数量。 */
  state(): Record<string, unknown>;
  /** 复制屏幕第 display 张，返回 {page, ms} 的 JSON（插2 判据 1 用它量耗时）。 */
  duplicate(display: number): Promise<string>;

  /** 删掉屏幕第 display 张（和缩略图上那个 × 是同一条路），返回删前删后的页数。 */
  del(display: number): Promise<string>;
  /** 打开着的标签（标签条只在一份以上时显示，数不到的时候用这个）。 */
  tabs(): { count: number; activeId: string | null; titles: string[] };
  /** 关掉当前标签——走的就是标签上那个 × 的同一条路（含「保存吗」的询问）。 */
  closeTab(): void;
  undo(): void;
  redo(): void;
  goto(display: number): void;
  zoom(percent: number): void;
  tool(name: string): boolean;
  /** 直尺（S27）：不传参数读状态，传 true 打开、false 关掉、传对象就改那几项。 */
  ruler(arg?: boolean | Partial<RulerState>): RulerState;
  /** 视图模式（S28）：不传读状态，传 "scroll"/"single"/"double" 就换过去（与菜单同一条路）。 */
  view(arg?: "scroll" | "single" | "double"): {
    mode: string;
    setting: unknown;
    rows: number;
    shownPages: number[];
  };
  /** 第 display 张上的每一笔的全部点（页面坐标），吸附/不吸附要拿它算距离。 */
  strokesOf(display: number): { id: string; tool: string; color: string; line: string; pts: number[][] }[];
  /** 笔迹缓存计数（只读诊断）：整块重画 / 补烘新笔 / 只换最后一笔（拉直）。传 true 先归零。 */
  inkCache(reset?: boolean): { rebuilds: number; appends: number; defers: number };
  /** 线型（S29）：不传读当前「下一笔」的线型，传 "solid"/"dashed"/"wavy"/"strike" 就换过去。 */
  lineStyle(arg?: string): { line: string; menu: string };
  /** 铅笔盒（S33）：每一条的线型、锁定、以及现在是不是正在用的那条。 */
  pens(): {
    id: string;
    tool: string;
    color: string;
    width: number;
    line: string;
    lock: boolean;
    shape?: string;
    stamp?: string;
    /** 图章条目的「大小 %」（插24）：不写 = 100%。 */
    scale?: number;
    radius?: number;
    active: boolean;
  }[];
  /** 往铅笔盒里加一条（和界面上「加一支笔」走同一个 saveItems），返回新条目的 id。 */
  penAdd(patch: {
    tool?: string;
    color?: string;
    width?: number;
    opacity?: number;
    line?: string;
    lock?: boolean;
    shape?: string;
    stamp?: string;
    radius?: number;
    fill?: string | null;
    fillOpacity?: number;
  }): string;
  /**
   * 点某一条（等价于在铅笔栏里点它一下），返回点完以后用的工具。
   * dry 只对「图片」条目有效：跳过挑图对话框，只验「工具没被改掉」（S39a 判据 3）。
   */
  penTap(id: string, dry?: boolean): string | null;
  /** 从铅笔盒里删掉一条（和界面上删除走同一个 saveItems），返回删完还剩几条。 */
  penRemove(id: string): number;
  /** 把某一条挪到第 to 位（和铅笔栏里拖动排序走同一个 splice + saveItems），返回挪完的 id 顺序。 */
  penMove(id: string, to: number): string[];
  /** 设置（S39c）：不传 value 读一项，传了就写（和设置面板点一下同一条 setValue 路）。 */
  setting(key: string, value?: unknown): unknown;
  /** 批注工具当前的参数（S39a：条目点下去有没有把颜色 / 图章种类带过来）。 */
  objTool(): Record<string, unknown>;
  /**
   * 只读：某一页上摆着的批注对象（插24 量「盖了几枚、多大、中心在哪」用）。
   * 不传 page 就把所有页一起给出来，免得尺子对「哪一页是第几页」猜错。
   */
  objects(page?: number): { page: number; list: Record<string, unknown>[] }[];
  /** 点某一条上的「调参」小圆点（真实 DOM 点击），等一帧后返回参数面板在不在。 */
  penParams(id: string): Promise<boolean>;
  /** 选中的那一笔（S29）：页面、id、线型、颜色；没选中返回 null。 */
  inkSel(): { page: number; id: string; line: string; color: string } | null;
  /**
   * 套索圈中的那一片（S37）：哪一页、哪几笔（页上顺序）、合起来的外接框（页面点）。
   * 只读界面 store，不改任何东西。
   */
  lasso(): {
    page: number;
    ids: string[];
    /** 套索同时圈中的形状 id（插21）。 */
    objIds: string[];
    /** 选中框 = 笔迹并集 ∪ 形状并集。 */
    box: { x: number; y: number; w: number; h: number } | null;
  } | null;
  /**
   * 最近一次跨页移动（S37b）：从哪页到哪页、搬了几笔、**这条命令本身**花了多少毫秒。
   * 只读 `store/lasso.ts` 里记下的那一条，不触发任何动作。
   */
  lassoCross(): { from: number; to: number; count: number; ms: number; at: number } | null;
  /**
   * 收藏夹（S28-实现1）：内存里现在有几条、每条几笔、每笔什么线型。
   * 只读 store，不碰盘 —— 「盘上到底写没写」由尺子自己读 `收藏夹.json` 对账。
   */
  fav(): { count: number; items: { id: string; kind: string; strokes: number; lines: string[]; w: number; h: number }[] };
  /** 走界面上那个「放到这一页」的同一条 place，返回放完的条名（失败 null）。 */
  favPlace(id: string): Promise<string | null>;
  /** 这一页手写按「外框挨着」聚成的小组（F5）：每组给 id 列表，和界面上那些按钮一一对应。 */
  favCandidates(display: number): string[][];
  /** 打开收藏夹面板（复刻「⋯ → 收藏夹」那一次 openFavorites，不绕任何东西）。 */
  favOpen(): boolean;
  /** 收藏夹「悬在笔尖」的状态（插32）：正悬着哪一条、连续放置勾没勾。只读。 */
  favHover(): { itemId: string | null; keep: boolean };
  /** 第 display 张上的图章（S12）：外框按页面点算，关重开、导出前后都拿这个数比对。 */
  stamps(display: number): { id: string; kind: string; x: number; y: number; w: number; h: number; color: string; text: string | null }[];
  /** 第 display 张上的形状（S38）：外框按页面点算，圆角半径没写就报 0。 */
  shapes(display: number): { id: string; shape: string; x: number; y: number; w: number; h: number; radius: number; width: number; stroke: string; fill: string | null; baked: boolean }[];
  /**
   * 造一个矩形批注（S36 的白块）：走的就是界面上「拖一个矩形」那条 addObject，
   * 只是把外框和填充色直接给出来，省掉点工具、拖鼠标那段容易抖的步骤。
   */
  rectPlace(display: number, x: number, y: number, w: number, h: number, fill?: string | null): { id: string } | null;
  /** 把白块压制进纸（S36 的同一个 bakeObject）。 */
  bake(display: number, id: string): boolean;
  /** 盖一枚图章（走的就是「点一下放上去」那条 store 动作）。不传 w/h 用默认大小。 */
  stampPlace(display: number, kind: string, x: number, y: number, w?: number, h?: number): { id: string; kind: string; x: number; y: number; w: number; h: number } | null;
  /**
   * 撤销栈现在的深度与主人（S28-实现2 判据 U1–U4）：done/undone 两个数 + 这份栈归哪份文档。
   * 只读，不改栈。
   */
  historyDepth(): { undo: number; redo: number; owner: string | null };
  /** 最近几条提示（U2 要读「换过文档，撤销记录已重置。」有没有真的弹出来）。只读。 */
  toasts(): { text: string; tone: string }[];
  /** 验收专用：把写盘人为拖慢多少毫秒（0 = 关）。用来复现「写大 PDF 那几百毫秒里换文档」。 */
  slowIo(ms: number): number;
  /** 历史版本：盘上的清单（读的是索引 + 实际文件，与对话框同一条路）。 */
  versions(): Promise<{ keep: number; dir: string; items: { name: string; size: number; at: number; pages: number | null }[] }>;
  /** 快照自身耗时（毫秒）—— V5 判据要它。 */
  snapshotMs(): { last: number; all: number[] };
  /** 手动抄一版（不给来源就用「当前实际在用的那份」）。 */
  snapNow(): Promise<{ ok: boolean; name?: string; ms: number; error?: string }>;
  /** 恢复某一版（只碰磁盘；重载由调用方做）。 */
  restoreVersion(name: string): Promise<{ ok: boolean; count: number; error?: string }>;
  /** 插空白页（和「⋯ → 插入」落到同一个 insertBlankPages）。返回插在第几张，失败 null。 */
  insert(displayAt: number, count?: number): Promise<number | null>;
}

let seq = 0;

/** 设置里存的那个「默认视图」，用来验两个入口是不是同一份状态。 */
function useSettingsViewSetting(): unknown {
  return useSettings.getState().values.defaultView;
}

function makeStroke(points: number[][]): Stroke {
  const doc = useDoc.getState();
  seq += 1;
  return {
    id: `t${Date.now().toString(36)}-${seq}`,
    tool: doc.tool === "highlighter" ? "highlighter" : "pen",
    color: doc.color,
    width: doc.width,
    opacity: doc.opacity,
    points: points.map(([x, y]) => ({ x, y, p: 0.5 })),
    at: Date.now(),
    line: doc.lineStyle === "solid" ? undefined : doc.lineStyle,
  };
}

const bridge: TestBridge = {
  version: APP_VERSION,

  async open(path) {
    const files = await filesFromPaths([path]);
    if (files.length === 0) throw new Error(`不是 PDF 或者读不到：${path}`);
    await openFiles(files);
    const doc = useDoc.getState();
    if (doc.title === "" && doc.pageCount === 0) throw new Error("打开后没有页面，看看文件是不是坏了");
    return `已打开 ${doc.title}，${doc.pageCount} 页`;
  },

  draw(display, points) {
    const doc = useDoc.getState();
    if (points.length < 2) throw new Error("至少要两个点");
    const key = doc.pageKeyAt(Math.max(0, display - 1));
    doc.addStroke(key, makeStroke(points));
    return Object.values(useDoc.getState().ink).reduce((sum, list) => sum + list.length, 0);
  },

  /** 复制屏幕第 display 张，返回新的第几页 + 这条路走了多少毫秒（插2 的判据 1）。 */
  async duplicate(display) {
    const t0 = performance.now();
    const at = await useDoc.getState().duplicatePageAt(Math.max(0, display - 1));
    return JSON.stringify({ page: at, ms: Math.round((performance.now() - t0) * 10) / 10 });
  },

  /** 删页（和缩略图上那个 × 同一条路）：返回删前删后的页数，好判「被拒了没」。 */
  async del(display) {
    const before = useDoc.getState().pageCount;
    const seen = useFeedback.getState().toasts.length;
    await useDoc.getState().removePageAt(Math.max(0, display - 1));
    const after = useDoc.getState().pageCount;
    // 把这一下新冒出来的提示一并带回去：删被借用的原件页会被拒，拒绝的理由就在提示里。
    const toast = useFeedback.getState().toasts.slice(seen).map((t) => t.text);
    return JSON.stringify({ before, after, toast });
  },

  async save(mode, target) {
    const outcome = mode === "ink" ? await saveWithInk(target) : await saveNow();
    return typeof outcome === "string" ? outcome : JSON.stringify(outcome);
  },

  state() {
    const doc = useDoc.getState();
    const ink = doc.ink;
    const keys = Object.keys(ink);
    const currentKey = doc.pageKeyAt(Math.max(0, doc.currentPage - 1));
    return {
      version: APP_VERSION,
      title: doc.title,
      id: doc.id,
      pageCount: doc.pageCount,
      currentPage: doc.currentPage,
      zoom: doc.zoom,
      fitMode: doc.fitMode,
      viewReady: doc.viewReady,
      viewMode: doc.viewMode,
      tool: doc.tool,
      fileDirty: doc.fileDirty,
      dirty: doc.dirty,
      inkPages: keys.length,
      inkStrokes: keys.reduce((sum, key) => sum + (ink[Number(key)]?.length ?? 0), 0),
      inkStrokesHere: ink[currentKey]?.length ?? 0,
      /** 现在选中的批注（S36 判据「压制后点不中」要的量）。 */
      selected: doc.selected ? { page: doc.selected.page, id: doc.selected.id } : null,
      // 每页的显示角度（插1 的判据要报这个数：转了没转、转了几次）
      rotations: doc.rotations.slice(),
      // 页序与复制页（插2 的判据要报这两个：复制页插在第几张、借的是原件第几页）
      pageOrder: doc.pageOrder.slice(),
      aliases: { ...doc.aliases },
      vRots: { ...doc.vRots },
    };
  },

  tabs() {
    const tabs = useTabs.getState();
    return {
      count: tabs.tabs.length,
      activeId: tabs.activeId,
      titles: tabs.tabs.map((one) => one.title),
    };
  },

  closeTab() {
    const id = useTabs.getState().activeId;
    if (id) requestCloseTab(id);
  },

  undo() {
    // 走键盘那条同一条路（historyActions 是唯一入口）：空栈时的提示也能一起验。
    undoOnce();
  },
  redo() {
    redoOnce();
  },
  historyDepth() {
    return { undo: history.undoDepth(), redo: history.redoDepth(), owner: history.owner };
  },
  toasts() {
    return useFeedback.getState().toasts.map((one) => ({ text: one.text, tone: one.tone }));
  },
  slowIo(ms) {
    setIoDelay(ms);
    return Number(ms) || 0;
  },

  async versions() {
    const id = useDoc.getState().id;
    const dir = id ? versionDirOf(useLibraryDocFolder(id)) : "";
    const items = id ? await listVersions(id) : [];
    return {
      keep: keepCount(),
      dir,
      items: items.map((one) => ({ name: one.name, size: one.size, at: one.at, pages: one.pages })),
    };
  },

  snapshotMs() {
    return snapshotTiming();
  },

  async snapNow() {
    const doc = useDoc.getState();
    if (!doc.id) return { ok: false, ms: 0, error: "没有文档" };
    const live = docFilePath() ?? joinPath(useLibraryDocFolder(doc.id), "原文.pdf");
    return snapshotVersion(doc.id, live, doc.pageCount);
  },

  async restoreVersion(name) {
    const doc = useDoc.getState();
    if (!doc.id) return { ok: false, count: 0, error: "没有文档" };
    return restoreVersion(doc.id, name, doc.pageCount);
  },
  async insert(displayAt, count = 1) {
    return useDoc.getState().insertBlankPages({ displayAt, count, spec: { ...INSERT_DEFAULT } });
  },
  goto(display) {
    useDoc.getState().setCurrentPage(display);
  },

  zoom(percent) {
    useDoc.getState().setZoom(percent, "free");
  },

  tool(name) {
    const doc = useDoc.getState();
    doc.setTool(name as Tool);
    return useDoc.getState().tool === name;
  },

  ruler(arg) {
    if (arg === true) enableRuler();
    else if (arg === false) disableRuler();
    else if (arg && typeof arg === "object") useUi.getState().setRuler(arg);
    return { ...useUi.getState().ruler };
  },

  view(arg) {
    if (arg) applyViewMode(arg);
    const doc = useDoc.getState();
    return {
      mode: doc.viewMode,
      setting: useSettingsViewSetting(),
      rows: document.querySelectorAll(".canvas-pages .page-row").length,
      shownPages: [...document.querySelectorAll(".canvas-pages .page-row .page-shell")].map((el) =>
        Number((el as HTMLElement).dataset.page ?? "0"),
      ),
    };
  },

  strokesOf(display) {
    const doc = useDoc.getState();
    const key = doc.pageKeyAt(Math.max(0, display - 1));
    return (doc.ink[key] ?? []).map((one) => ({
      id: one.id,
      tool: one.tool,
      color: one.color,
      line: lineOf(one.line),
      // 线宽是页面点（S37 要验「整体放大时线宽跟着 ×1.5」）。
      width: Math.round(one.width * 1000) / 1000,
      pts: one.points.map((p) => [Math.round(p.x * 1000) / 1000, Math.round(p.y * 1000) / 1000]),
    }));
  },

  inkCache(reset) {
    if (reset) resetCacheStats();
    return { rebuilds: cacheStats.rebuilds, appends: cacheStats.appends, defers: cacheStats.defers };
  },

  lineStyle(arg) {
    const doc = useDoc.getState();
    if (arg) doc.setLineStyle(arg as StrokeLineStyle);
    const now = useDoc.getState().lineStyle;
    const row = [...document.querySelectorAll('[data-menu="line"]')][0] as HTMLElement | undefined;
    return { line: now, menu: row ? (row.innerText || "").trim() : "" };
  },

  pens() {
    const doc = useDoc.getState();
    return snapshotItems().map((one) => ({
      id: one.id,
      tool: one.tool,
      color: one.color,
      width: one.width,
      line: lineOf(one.line),
      lock: one.lock !== false,
      shape: one.shape,
      stamp: one.stamp,
      scale: one.scale,
      radius: one.radius,
      active: isActive(
        one,
        doc.tool,
        doc.tool === "highlighter" ? doc.highlighterColor : doc.color,
        doc.tool === "highlighter" ? doc.highlighterWidth : doc.width,
        doc.opacity,
      ),
    }));
  },

  penAdd(patch) {
    const base = newItem((patch.tool as Tool) ?? "pen", patch.shape as ShapeKind | undefined, patch.stamp as StampKind | undefined);
    const one: PenItem = {
      ...base,
      ...(patch.color ? { color: patch.color } : {}),
      ...(patch.width ? { width: patch.width } : {}),
      ...(patch.opacity !== undefined ? { opacity: patch.opacity } : {}),
      ...(patch.line ? { line: lineOf(patch.line) } : {}),
      ...(patch.lock === undefined ? {} : { lock: patch.lock }),
      // radius 显式给 0 也要生效：newItem 会继承当前工具的圆角，不覆盖就测不出「方角」。
      ...(patch.radius === undefined ? {} : { radius: patch.radius > 0 ? patch.radius : undefined }),
      ...(patch.fill === undefined ? {} : { fill: patch.fill }),
      ...(patch.fillOpacity === undefined ? {} : { fillOpacity: patch.fillOpacity }),
    };
    saveItems([...snapshotItems(), one]);
    return one.id;
  },

  penTap(id, dry = false) {
    const one = snapshotItems().find((item) => item.id === id);
    if (!one) return null;
    applyItem(one, { dry });
    return useDoc.getState().tool;
  },

  penRemove(id) {
    const keep = snapshotItems().filter((item) => item.id !== id);
    saveItems(keep);
    return keep.length;
  },

  penMove(id, to) {
    const list = snapshotItems();
    const from = list.findIndex((one) => one.id === id);
    if (from < 0) return list.map((one) => one.id);
    const next = [...list];
    const [one] = next.splice(from, 1);
    next.splice(Math.max(0, Math.min(next.length, to)), 0, one);
    saveItems(next);
    return next.map((item) => item.id);
  },

  setting(key, value) {
    // 读一项设置；传了 value 就走 setValue（和设置面板点一下同一条路，照样 500ms 后写盘）。
    if (value === undefined) return useSettings.getState().values[key];
    useSettings.getState().setValue(key, value);
    return useSettings.getState().values[key];
  },

  objTool() {
    const o = useObjTool.getState();
    return {
      shape: o.shape,
      color: o.color,
      width: o.width,
      opacity: o.opacity,
      noteColor: o.noteColor,
      markColor: o.markColor,
      markStyle: o.markStyle,
      stamp: o.stamp,
      stampColor: o.stampColor,
      stampScale: o.stampScale,
      size: o.size,
    };
  },

  objects(page) {
    // 只读：把某一页（或所有页）的对象摊平成普通数据，尺子拿它算尺寸 / 中心 / 数量。
    const book = useDoc.getState().objects;
    const keys = Object.keys(book)
      .map(Number)
      .filter((n) => Number.isFinite(n) && (page === undefined || n === page))
      .sort((a, b) => a - b);
    return keys.map((key) => ({
      page: key,
      list: (book[key] ?? []).map((one) => {
        // 引线 / 高亮没有直接的 x/y/w/h，统一走 boundsOf，尺子拿到的永远是一个外框。
        const box = boundsOf(one);
        return {
          id: one.id,
          kind: one.kind,
          x: box.x,
          y: box.y,
          w: box.w,
          h: box.h,
          stamp: (one as { stamp?: string }).stamp ?? null,
          color: (one as { color?: string }).color ?? null,
          baked: (one as { baked?: boolean }).baked === true,
        };
      }),
    }));
  },

  async penParams(id) {
    const idx = snapshotItems().findIndex((item) => item.id === id);
    if (idx < 0) return false;
    const wrap = document.querySelectorAll(".tray-item-wrap")[idx] as HTMLElement | undefined;
    const caret = wrap?.querySelector(".tray-caret") as HTMLElement | null;
    if (!caret) return false;
    caret.click();
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    return Boolean(document.querySelector(".pen-params"));
  },

  inkSel() {    const sel = useUi.getState().inkSel;
    if (!sel) return null;
    const one = (useDoc.getState().ink[sel.page] ?? []).find((s) => s.id === sel.id);
    if (!one) return null;
    return { page: sel.page, id: one.id, line: lineOf(one.line), color: one.color };
  },

  lasso() {
    const ui = useUi.getState();
    const group = ui.inkGroup;
    const og = ui.objGroup;
    const page = group?.page ?? og?.page ?? null;
    if (page === null) return null;
    const list = useDoc.getState().ink[page] ?? [];
    const ids = new Set(group?.ids ?? []);
    const picked = list.filter((one) => ids.has(one.id));
    const objs = useDoc.getState().objects[page] ?? [];
    const oids = new Set(og?.ids ?? []);
    const opicked = objs.filter((one) => oids.has(one.id));
    const box = unionBox(boxOfStrokes(picked), boxOfObjects(opicked));
    return {
      page,
      ids: picked.map((one) => one.id),
      objIds: opicked.map((one) => one.id),
      box: box ? { x: box.x, y: box.y, w: box.w, h: box.h } : null,
    };
  },

  lassoCross() {
    return lastCross.value;
  },

  fav() {
    const items = useFavorites.getState().items;
    return {
      count: items.length,
      items: items.map((one) => {
        const many = Array.isArray(one.content.strokes) ? (one.content.strokes as FavStroke[]) : null;
        const lines = many
          ? many.map((s) => lineOf(s.line))
          : one.kind === "stroke"
            ? [lineOf(one.style.line)]
            : [];
        return {
          id: one.id,
          kind: one.kind,
          strokes: many ? many.length : one.kind === "stroke" ? 1 : 0,
          lines,
          w: Math.round(one.box.w * 100) / 100,
          h: Math.round(one.box.h * 100) / 100,
        };
      }),
    };
  },

  async favPlace(id) {
    return useFavorites.getState().place(id);
  },

  favCandidates(display) {
    const doc = useDoc.getState();
    const key = doc.pageKeyAt(Math.max(0, display - 1));
    return groupStrokes(doc.ink[key] ?? []).map((list) => list.map((one) => one.id));
  },

  favOpen() {
    useUi.getState().openFavorites();
    return useUi.getState().favoritesOpen;
  },

  favHover() {
    const h = useFavHover.getState();
    return { itemId: h.itemId, keep: h.keep };
  },

  stamps(display) {
    const doc = useDoc.getState();
    const key = doc.pageKeyAt(Math.max(0, display - 1));
    return (doc.objects[key] ?? [])
      .filter((one): one is StampObj => one.kind === "stamp")
      .map((one) => ({
        id: one.id,
        kind: one.stamp,
        x: Math.round(one.x * 100) / 100,
        y: Math.round(one.y * 100) / 100,
        w: Math.round(one.w * 100) / 100,
        h: Math.round(one.h * 100) / 100,
        color: one.color,
        text: one.text ?? null,
      }));
  },

  shapes(display) {
    const doc = useDoc.getState();
    const key = doc.pageKeyAt(Math.max(0, display - 1));
    return (doc.objects[key] ?? [])
      .filter((one): one is ShapeObj => one.kind === "shape")
      .map((one) => ({
        id: one.id,
        shape: one.shape,
        x: Math.round(one.x * 100) / 100,
        y: Math.round(one.y * 100) / 100,
        w: Math.round(one.w * 100) / 100,
        h: Math.round(one.h * 100) / 100,
        // 老文件没有这个字段 ⇒ 0 ⇒ 方角（S38 判据 ③）。
        radius: typeof one.radius === "number" && one.radius > 0 ? one.radius : 0,
        /** 线宽原值（插30 判据 W2/W4 读它：是不是精确落到 2.1 / 4.5，不被取整）。 */
        width: one.width,
        stroke: one.stroke,
        fill: one.fill ?? null,
        /** 压制过没有（S36）：压制过 = 当纸用，选不中、拖不动、导出也压在内容上面。 */
        baked: one.baked === true,
      }));
  },

  stampPlace(display, kind, x, y, w, h) {
    const doc = useDoc.getState();
    const key = doc.pageKeyAt(Math.max(0, display - 1));
    const def = stampDef(kind as StampKind);
    const id = makeId();
    addObject(
      key,
      {
        kind: "stamp",
        id,
        x: Math.round(x * 10) / 10,
        y: Math.round(y * 10) / 10,
        w: w ?? def.w,
        h: h ?? def.h,
        stamp: STAMP_KINDS.includes(kind as StampKind) ? (kind as StampKind) : "check",
        color: useObjTool.getState().stampColor,
        text: kind === "date" ? todayStamp() : undefined,
      },
      "盖图章",
    );
    const made = (useDoc.getState().objects[key] ?? []).find((one): one is StampObj => one.id === id && one.kind === "stamp");
    return made ? { id, kind, x: Math.round(made.x * 100) / 100, y: Math.round(made.y * 100) / 100, w: Math.round(made.w * 100) / 100, h: Math.round(made.h * 100) / 100 } : null;
  },

  /** 造一个矩形批注（S36 的白块）：和界面上拖一个矩形走同一条 addObject。 */
  rectPlace(display, x, y, w, h, fill = "#ffffff") {
    const doc = useDoc.getState();
    const key = doc.pageKeyAt(Math.max(0, display - 1));
    const id = makeId();
    addObject(
      key,
      {
        kind: "shape",
        id,
        shape: "rect",
        x,
        y,
        w,
        h,
        stroke: "#ffffff",
        fill,
        width: 1,
        radius: 0,
        opacity: 1,
        fillOpacity: 1,
      },
      "加矩形",
    );
    // 造完把选中清掉：验收要从「没选中」开始，再自己点它（别把选中状态当成量到的结果）。
    useDoc.setState({ selected: null });
    return { id };
  },
  /** 把一张白块压制进纸里（插21 判据 L7：压制过的白块套索圈不中）。走的是右键菜单那条 bakeObject。 */
  bake(display: number, id: string): boolean {
    const doc = useDoc.getState();
    const key = doc.pageKeyAt(Math.max(0, display - 1));
    return bakeObject(key, id);
  },
};

function useLibraryDocFolder(id: string): string {
  return useLibrary.getState().docFolder(id);
}

/** 挂到 window 上。重复调用只挂一次。 */
export function installTestBridge(): void {
  const holder = window as Window & { __jtb?: TestBridge };
  if (!holder.__jtb) holder.__jtb = bridge;
}
