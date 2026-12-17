// 同时打开的那几份 PDF。缩略图面板顶部那一行标签就来自这里。
//
// 只有「正在编辑的那一份」住在 useDoc 里，其余的存在这个数组里（连 pdfjs 的文档对象一起），
// 切过去的时候把两边换一下：当下的状态存回标签、目标那份装回 useDoc。
// 这样不用把整个程序改成「多文档」，也不会为缩略图面板开新窗口。
import { create } from "zustand";
import type { Rotation } from "../ink/coords";
import type { InkBook, PageBox } from "../ink/types";
import type { ObjBook } from "../objects/types";
import { resetImages } from "../objects/images";
import { currentBytes, currentOpened, setSession } from "../pdf/session";
import { closePdf, type OpenedPdf } from "../pdf/document";
import { saveObjects } from "./annotationFiles";
import { useDoc, type FitMode, type ViewMode } from "./doc";
import type { AliasMap, RotMap } from "./vpages";
import { useLibrary } from "./library";
import { useUi } from "./ui";
import { openDocInNewWindow, releaseDoc } from "./windows";
import { useFeedback } from "../ui/feedback";

export interface DocTab {
  id: string;
  title: string;
  /** 这一份的 pdfjs 文档和原始字节；切换文档时要用它们换 session。 */
  opened: OpenedPdf | null;
  bytes: Uint8Array | null;
  ink: InkBook;
  objects: ObjBook;
  pageOrder: number[];
  /** 复制出来的页：负数页键 → 借的原件页号（见 store/vpages.ts）。 */
  aliases: AliasMap;
  /** 复制出来的页各自的方向。 */
  vRots: RotMap;
  sizes: PageBox[];
  rotations: Rotation[];
  currentPage: number;
  zoom: number;
  fitMode: FitMode;
  viewMode: ViewMode;
  /** 换走的时候这份还有没有没写进 PDF 的东西：标签栏上那个小圆点看的就是它。 */
  unsaved: boolean;
}

interface TabsState {
  tabs: DocTab[];
  activeId: string | null;
  /** 新开一份：把它登记进来并设为当前。 */
  push: (tab: DocTab) => void;
  /** 把当前这份的最新状态（笔迹、页序、页码）存回它自己的标签。 */
  snapshot: () => void;
  /** 切换到另一份。flush 传 false 表示别把这一份的笔迹往盘上写（「不保存」那条路）。 */
  switchTo: (id: string, opts?: { flush?: boolean }) => void;
  /** 关掉一个标签。discard 表示用户选了「不保存」，别把内存里的笔迹写进资料库。 */
  closeTab: (id: string, opts?: { discard?: boolean }) => void;
  /** 把某个标签拖到第 to 位（0 开始）。 */
  reorder: (fromId: string, to: number) => void;
  reset: () => void;
}

/** 把当前这份的笔迹和批注先落盘，再切走，改过没存的东西不会丢。 */
function flushCurrent(): void {
  const doc = useDoc.getState();
  if (!doc.id) return;
  void (async () => {
    try {
      await useLibrary.getState().saveInk(doc.id as string, doc.ink);
      await saveObjects(doc.id as string, doc.objects);
      await useLibrary.getState().updateEntry(doc.id as string, {
        lastPage: doc.currentPage,
        pageCount: doc.pageCount,
      });
    } catch {
      // 写不进去不影响切换，下一次自动保存还会再试。
    }
  })();
}

/** 现在这份要不要登记成标签（打开第二份之前调用）。 */
export function rememberCurrent(): DocTab | null {
  const doc = useDoc.getState();
  const opened = currentOpened();
  const bytes = currentBytes();
  if (!doc.id || !opened) return null;
  const tab: DocTab = {
    id: doc.id,
    title: doc.title,
    opened,
    bytes,
    ink: doc.ink,
    objects: doc.objects,
    pageOrder: doc.pageOrder,
    aliases: doc.aliases,
    vRots: doc.vRots,
    sizes: doc.sizes,
    rotations: doc.rotations,
    currentPage: doc.currentPage,
    zoom: doc.zoom,
    fitMode: doc.fitMode,
    viewMode: doc.viewMode,
    unsaved: doc.fileDirty || doc.dirty > 0,
  };
  const store = useTabs.getState();
  if (!store.tabs.some((one) => one.id === tab.id)) flushCurrent();
  store.push(tab);
  return tab;
}

/** 刚打开/刚载入的那一份登记成标签（它的状态已经在 useDoc 里了）。 */
export function registerCurrent(): void {
  const doc = useDoc.getState();
  const opened = currentOpened();
  const bytes = currentBytes();
  if (!doc.id || !opened) return;
  useTabs.getState().push({
    id: doc.id,
    title: doc.title,
    opened,
    bytes,
    ink: doc.ink,
    objects: doc.objects,
    pageOrder: doc.pageOrder,
    aliases: doc.aliases,
    vRots: doc.vRots,
    sizes: doc.sizes,
    rotations: doc.rotations,
    currentPage: doc.currentPage,
    zoom: doc.zoom,
    fitMode: doc.fitMode,
    viewMode: doc.viewMode,
    unsaved: doc.fileDirty || doc.dirty > 0,
  });
}

export const useTabs = create<TabsState>((set, get) => ({
  tabs: [],
  activeId: null,

  push: (tab) => {
    const before = get().tabs.find((one) => one.id === tab.id);
    set((s) => ({
      tabs: [...s.tabs.filter((one) => one.id !== tab.id), tab],
      activeId: tab.id,
    }));
    // 同一份文档重新登记（重开一次、页操作后重新打开）：旧的那个 pdfjs 文档没人再用了，
    // 这里顺手关掉，否则每重开一次就多占一份内存。
    if (before?.opened && before.opened !== tab.opened && before.opened !== currentOpened()) {
      void closePdf(before.opened.doc);
    }
  },

  snapshot: () => {
    const id = get().activeId;
    if (!id) return;
    const doc = useDoc.getState();
    // 已经切到别的文档了：session 里装的是别人，这时候记下来会把别人的字节算到这份头上。
    if (doc.id !== id) return;
    // 复制/删/插页会换掉 session 里的 pdfjs 文档和字节：只存笔迹不存这两个，
    // 切回来就是「页数是新的、PDF 是旧的」——背景错位、末页空白、导出对不上。
    const opened = currentOpened();
    const bytes = currentBytes();
    set((s) => ({
      tabs: s.tabs.map((one) =>
        one.id === id
          ? {
              ...one,
              opened: opened ?? one.opened,
              bytes: bytes ?? one.bytes,
              ink: doc.ink,
              objects: doc.objects,
              pageOrder: doc.pageOrder,
              aliases: doc.aliases,
              vRots: doc.vRots,
              currentPage: doc.currentPage,
              zoom: doc.zoom,
              fitMode: doc.fitMode,
              viewMode: doc.viewMode,
              sizes: doc.sizes,
              rotations: doc.rotations,
              unsaved: doc.fileDirty || doc.dirty > 0,
            }
          : one,
      ),
    }));
  },

  switchTo: (id, opts) => {
    const { activeId } = get();
    if (id === activeId) return;
    const target = get().tabs.find((one) => one.id === id);
    if (!target || !target.opened) return;
    if (opts?.flush !== false) flushCurrent();
    get().snapshot();
    resetImages();
    setSession(target.opened, target.bytes);
    useDoc.getState().load({
      id: target.id,
      title: target.title,
      sizes: target.sizes,
      rotations: target.rotations,
      ink: target.ink,
      objects: target.objects,
      viewMode: target.viewMode,
      lastPage: target.currentPage,
      pageOrder: target.pageOrder,
      aliases: target.aliases,
      vRots: target.vRots,
    });
    useDoc.getState().setZoom(target.zoom, target.fitMode);
    set({ activeId: id });
  },

  closeTab: (id, opts) => {
    const closing = get().tabs.find((one) => one.id === id);
    const rest = get().tabs.filter((one) => one.id !== id);
    const wasActive = get().activeId === id;
    set({ tabs: rest, activeId: wasActive ? rest[rest.length - 1]?.id ?? null : get().activeId });
    if (wasActive) {
      const next = rest[rest.length - 1];
      if (!next) {
        useDoc.getState().close();
        setSession(null, null);
      } else {
        // 换成剩下的最后一份：先把 activeId 清掉，switchTo 才不会以为「已经在这一份上了」。
        set({ activeId: null });
        // 「不保存」这条路上不许把刚关掉那份的笔迹写进资料库（flushCurrent 取的就是它）。
        get().switchTo(next.id, { flush: opts?.discard !== true });
      }
    }
    // 关掉的那一份要把 pdfjs 文档真释放掉（一份四十几兆）。只从数组里删，内存会一直涨。
    // 必须等 session 换走以后再销毁：销毁的一定是被关的那份，不是现在在用的。
    if (closing?.opened && closing.opened !== currentOpened()) void closePdf(closing.opened.doc);
    // 真关掉了就把窗口占位让出来（「挪去新窗口」那条路不会删掉新窗口的占位，见 windows.ts）。
    releaseDoc(id);
  },

  reorder: (fromId, to) => {
    const tabs = get().tabs;
    const from = tabs.findIndex((one) => one.id === fromId);
    if (from < 0) return;
    const goal = Math.max(0, Math.min(tabs.length - 1, to));
    if (from === goal) return;
    // 只挪次序，不动 activeId：拖完手上那份还是那份。
    const next = tabs.slice();
    const [moved] = next.splice(from, 1);
    next.splice(goal, 0, moved);
    set({ tabs: next });
  },

  reset: () => set({ tabs: [], activeId: null }),
}));

/**
 * 把某一个标签「挪」到一个新窗口里（S15）。
 *
 * 为什么是「挪」不是「再开一个」：一份文档只许住一个窗口（windows.ts 的占位表）；
 * 而且新窗口是从盘上读的，所以必须先把这一份的笔迹、批注、页码落到盘上，
 * 否则新窗口看到的是旧笔迹，接着两边的自动保存就开始互相盖。
 * 挪成功才在原窗口里关掉这个标签；被拒（已经在别的窗口开着）就原地不动。
 */
export async function moveTabToNewWindow(id: string): Promise<void> {
  const store = useTabs.getState();
  const before = store.tabs.find((one) => one.id === id);
  if (!before) return;
  // 当前这一份的最新状态还只在 useDoc 里，先存回标签，再照标签落盘。
  if (store.activeId === id) store.snapshot();
  const tab = useTabs.getState().tabs.find((one) => one.id === id) ?? before;
  const library = useLibrary.getState();
  try {
    await library.saveInk(id, tab.ink);
    await saveObjects(id, tab.objects);
    await library.updateEntry(id, { lastPage: tab.currentPage, pageCount: tab.sizes.length });
  } catch {
    // 落盘失败就别挪了：新窗口读不到最新笔迹，挪过去等于把那几笔藏起来。
    useFeedback.getState().toast("这一份没能先存到资料库，先不挪窗口了。再试一次。", "error");
    return;
  }
  if ((await openDocInNewWindow(id, tab.title)) !== "ok") return;
  // 已经挪过去了，原窗口这份直接撤掉（笔迹刚存过，不要再 flush 一遍）。
  useTabs.getState().closeTab(id, { discard: true });
}

/**
 * 点标签上的 ×（或滚轮中键）：这一份还有没写进 PDF 的东西就先问一句，绝不静默关掉。
 * 关的是后面那一个时先切过去——「保存」存的是当前这份，不切就存错了人。
 */
export function requestCloseTab(id: string): void {
  const store = useTabs.getState();
  const tab = store.tabs.find((one) => one.id === id);
  if (!tab) return;
  // 先记下它「上次换走时」还有没有没写进 PDF 的东西——切过去以后 useDoc 是新载入的，
  // fileDirty 一律是 false，只看那一刻会把后面那几份的都当成干净的。
  const stale = tab.unsaved;
  if (store.activeId !== id) store.switchTo(id);
  const doc = useDoc.getState();
  if (doc.id === id && (doc.fileDirty || doc.dirty > 0 || stale)) {
    useUi.getState().askCloseTab(id);
    return;
  }
  store.closeTab(id);
}
