// 书签：跟着文档走。存在 <资料库>\文档\<文档>\书签.json，关掉软件重开还在。
// 书签只影响「跳到哪一页」，不参与导出——导出走 src/pdf/export.ts，根本不看这个文件。
//
// 页码口径（S17a）：**存原件页号，不存屏幕页**。拖动调序、删页插页以后页会被挪走，
// 原件页号不会变，所以书签永远指着同一页内容；屏幕上第几张由调用方用
// `displayOfOriginal()` 现算。旧文件（version 1）存的是当时的屏幕页，读进来时按当前页序反查一次。
import { create } from "zustand";
import { ensureDir, joinPath, readText, writeText } from "../platform/files";
import { originalOfDisplay } from "./pagedata";
import { useDoc } from "./doc";
import { useLibrary } from "./library";

export interface Bookmark {
  id: string;
  /** 1 开始的原件页号（不是屏幕第几张）。 */
  page: number;
  name: string;
  at: number;
}

/** 当前写 v2：`page` 是原件页号。v1 存的是屏幕页，读到时迁移一次。 */
interface BookmarkFile {
  version: 2;
  items: Bookmark[];
}

interface BookmarkState {
  docId: string | null;
  items: Bookmark[];
  load: (docId: string) => Promise<void>;
  clear: () => void;
  add: (page: number, name: string) => Promise<Bookmark | null>;
  rename: (id: string, name: string) => Promise<void>;
  remove: (id: string) => Promise<void>;
}

export const BOOKMARK_FILE = "书签.json";

/**
 * 每次 `load` 递增一次。异步读盘 / 迁移写完回来时对不上这个数，
 * 就说明期间已经切到别的文档了 —— 这份结果直接丢掉（R10 竞态）。
 */
let generation = 0;

function parse(raw: string | null): { items: Bookmark[]; legacy: boolean } {
  if (!raw) return { items: [], legacy: false };
  try {
    const data = JSON.parse(raw) as BookmarkFile;
    if (!data || !Array.isArray(data.items)) return { items: [], legacy: false };
    const items = data.items
      .filter((b) => b && Number(b.page) >= 1)
      .map((b) => ({
        id: String(b.id ?? `bm-${b.page}-${b.at ?? 0}`),
        page: Number(b.page),
        name: String(b.name ?? `第 ${b.page} 页`),
        at: Number(b.at ?? Date.now()),
      }))
      .sort((a, b) => a.page - b.page || a.at - b.at);
    return { items, legacy: Number((data as { version?: unknown }).version ?? 1) < 2 };
  } catch {
    return { items: [], legacy: false };
  }
}

export const useBookmarks = create<BookmarkState>((set, get) => ({
  docId: null,
  items: [],

  load: async (docId) => {
    const mine = ++generation;
    // 先认下「现在是哪一份」、并把这上面一份的条目清掉：
    // 读盘回来之前面板宁可空着，也不能挂着上一份的书签（那样 Ctrl+D 会写进上一份）。
    if (get().docId !== docId || get().items.length > 0) set({ docId, items: [] });
    const folder = useLibrary.getState().docFolder(docId);
    const raw = await readText(joinPath(folder, BOOKMARK_FILE));
    if (mine !== generation) return;
    const parsed = parse(raw);
    // v1 的 page 是「当时屏幕上的第几张」，按现在这份文档的页序反查成原件页号。
    const items = parsed.legacy
      ? parsed.items.map((b) => ({ ...b, page: originalOfDisplay(useDoc.getState().pageOrder, b.page) }))
      : parsed.items;
    if (mine !== generation) return;
    set({ docId, items });
    if (parsed.legacy && items.length > 0) {
      // 迁移结果立刻写回去：不然下次再读还是 v1，那时页序可能又变了，会越算越错。
      await save(docId, items);
      if (mine !== generation) return;
      console.info(`书签升级到 version 2：${items.length} 条按当前页序换成原件页号`);
    }
  },

  clear: () => {
    generation += 1; // 让还在路上的那次读盘作废
    set({ docId: null, items: [] });
  },

  add: async (page, name) => {
    const docId = get().docId;
    if (!docId) return null;
    // 切文档的那一瞬 store 里认的可能还是上一份：宁可这次不加，也不写进别人的 书签.json。
    const liveId = useDoc.getState().id;
    if (liveId && liveId !== docId) return null;
    // page 传进来的是屏幕第几张（用户看到的那一页），存的是原件页号。
    const original = originalOfDisplay(useDoc.getState().pageOrder, page);
    const clean = name.trim() || `第 ${page} 页`;
    const exists = get().items.find((b) => b.page === original && b.name === clean);
    if (exists) return exists;
    const bookmark: Bookmark = {
      id: `bm-${original}-${Date.now().toString(36)}`,
      page: original,
      name: clean,
      at: Date.now(),
    };
    set({ items: [...get().items, bookmark].sort((a, b) => a.page - b.page || a.at - b.at) });
    await save(get().docId, get().items);
    return bookmark;
  },

  rename: async (id, name) => {
    const clean = name.trim();
    if (!clean) return;
    set({ items: get().items.map((b) => (b.id === id ? { ...b, name: clean } : b)) });
    await save(get().docId, get().items);
  },

  remove: async (id) => {
    set({ items: get().items.filter((b) => b.id !== id) });
    await save(get().docId, get().items);
  },
}));

async function save(docId: string | null, items: Bookmark[]): Promise<void> {
  if (!docId) return;
  const folder = useLibrary.getState().docFolder(docId);
  await ensureDir(folder);
  const file: BookmarkFile = { version: 2, items };
  await writeText(joinPath(folder, BOOKMARK_FILE), JSON.stringify(file, null, 2));
}
