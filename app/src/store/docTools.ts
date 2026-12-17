// 「文档工具」面板背后的三件事：合并、拆分、提取。
// 三件都是先在内存里把新文档整份做出来，成功以后才写进资料库，
// 所以出错或者点了取消，资料库里不会多出半份文件。
import { create } from "zustand";
import { normalizeOrder, toInkBook } from "./pagedata";
import {
  buildPiece,
  collectIndexes,
  loadSource,
  mergeDocs,
  parseRanges,
  rangeLabel,
  type DocSnapshot,
  type Piece,
} from "./pageio";
import { loadObjects, saveObjects } from "./annotationFiles";
import { readDocumentFiles, useLibrary, type LibraryEntry } from "./library";
import { currentBytes } from "../pdf/session";
import { useDoc } from "./doc";

/** 点了取消就把这一位立起来，正在跑的循环下一步就停。 */
let cancelled = false;

function stampNow(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}-${p(d.getMinutes())}`;
}

function stripPdf(name: string): string {
  return (name || "未命名").replace(/\.pdf$/i, "");
}

/**
 * 这份文档里有没有「复制出来的页」（负数页键，见 store/vpages.ts）。
 * 合并/拆分/提取都是按 PDF 物理页抽页的，复制页在 PDF 里没有对应的页；
 * 与其抽出一份错页的文件，不如先说清楚该怎么办。
 */
function virtualGuard(aliases: Record<number, number> | undefined, what: string): string | null {
  if (!aliases || Object.keys(aliases).length === 0) return null;
  return `这份文档里有复制出来的页（PDF 里没有对应的页），${what}之前先用「保存一份带笔迹的 PDF」，再对那一份操作。`;
}

interface DocToolsState {
  running: boolean;
  done: number;
  total: number;
  message: string;
  results: string[];
  merge: (ids: string[]) => Promise<void>;
  split: (text: string) => Promise<void>;
  extract: (text: string) => Promise<void>;
  cancel: () => void;
  reset: () => void;
}

/** 把做好的那份写进资料库，返回它的记录。 */
async function createDoc(name: string, piece: Piece): Promise<LibraryEntry | null> {
  const lib = useLibrary.getState();
  const fileName = /\.pdf$/i.test(name) ? name : `${name}.pdf`;
  const [entry] = await lib.importFiles([{ name: fileName, path: "", bytes: piece.bytes }]);
  if (!entry) return null;
  await lib.saveInk(entry.id, piece.ink);
  await saveObjects(entry.id, piece.objects);
  return entry;
}

export const useDocTools = create<DocToolsState>((set, get) => ({
  running: false,
  done: 0,
  total: 0,
  message: "",
  results: [],

  reset: () => set({ message: "", results: [], done: 0, total: 0 }),

  cancel: () => {
    cancelled = true;
    set({ message: "已取消：这次一份文件都没生成。" });
  },

  merge: async (ids) => {
    if (get().running) return;
    if (ids.length < 2) {
      set({ message: "至少选两份文档才能合并。", results: [] });
      return;
    }
    set({ running: true, done: 0, total: 0, message: "", results: [] });
    cancelled = false;
    try {
      const firstGuarded = useLibrary
        .getState()
        .entries.filter((e) => ids.includes(e.id))
        .map((e) => virtualGuard(e.aliases, "合并"))
        .find((one) => one !== null);
      if (firstGuarded) {
        set({ running: false, message: firstGuarded, results: [] });
        return;
      }
      const sources: { name: string; snap: DocSnapshot }[] = [];
      for (const id of ids) {
        const entry = useLibrary.getState().entries.find((e) => e.id === id);
        if (!entry) continue;
        const { bytes, pages } = await readDocumentFiles(id);
        const order = normalizeOrder(entry.pageOrder, 0 + (await countOf(bytes)));
        sources.push({
          name: entry.fileName,
          snap: {
            bytes,
            order,
            rotations: (entry.rotations ?? []).map((n) => n as 0 | 90 | 180 | 270),
            ink: toInkBook(pages),
            objects: await loadObjects(id),
          },
        });
      }
      const name = `合并 ${stampNow()}`;
      const merged = await mergeDocs(sources, name, {
        onProgress: (done, total) => set({ done, total }),
        isCancelled: () => cancelled,
      });
      if (!merged.piece) {
        set({ running: false, message: "已取消：这次一份文件都没生成。" });
        return;
      }
      const entry = await createDoc(name, merged.piece);
      const first = merged.from[0];
      const last = merged.from[merged.from.length - 1];
      set({
        running: false,
        message: entry
          ? `合并好了：${merged.pages} 页，存成「${entry.fileName}」。第 1 页来自《${first.name}》第 ${first.page} 页，最后一页来自《${last.name}》第 ${last.page} 页。`
          : "合并出来了，但写进资料库失败。",
        results: entry ? [`${entry.fileName} · ${merged.pages} 页`] : [],
      });
    } catch {
      set({ running: false, message: "合并失败了：其中有文档读不出来，这次一份文件都没生成。" });
    }
  },

  split: async (text) => {
    if (get().running) return;
    const doc = useDoc.getState();
    const bytes = currentBytes();
    if (!doc.id || !bytes) {
      set({ message: "先打开要拆的那份文档。", results: [] });
      return;
    }
    const parsed = parseRanges(text, doc.pageCount);
    if (!parsed.ok) {
      set({ message: parsed.error, results: [] });
      return;
    }
    const guarded = virtualGuard(doc.aliases, "拆分");
    if (guarded) {
      set({ message: guarded, results: [] });
      return;
    }
    set({ running: true, done: 0, total: 0, message: "", results: [] });
    cancelled = false;
    try {
      const snap: DocSnapshot = {
        bytes,
        order: doc.pageOrder,
        rotations: doc.rotations,
        ink: doc.ink,
        objects: doc.objects,
      };
      const src = await loadSource(bytes);
      const total = parsed.ranges.reduce((n, r) => n + (r.to - r.from + 1), 0);
      set({ total });
      const base = stripPdf(doc.title);
      // 先把每一段都在内存里做出来；一段没做完（点了取消）就整批不落盘，
      // 这样「已取消：一份文件都没生成」这句话才是真的。
      const pieces: Piece[] = [];
      let startAt = 0;
      for (const range of parsed.ranges) {
        const indexes = collectIndexes(doc.pageOrder, [range]);
        const piece = await buildPiece(
          src,
          snap,
          indexes,
          `${base} 第${rangeLabel(range)}页`,
          { onProgress: (done) => set({ done }), isCancelled: () => cancelled },
          startAt,
          total,
        );
        if (!piece) {
          set({ running: false, message: "已取消：这次一份文件都没生成。", results: [] });
          return;
        }
        pieces.push(piece);
        startAt += piece.pages;
      }
      const made: string[] = [];
      for (const piece of pieces) {
        const entry = await createDoc(piece.name, piece);
        if (!entry) throw new Error("写不进资料库");
        made.push(`${entry.fileName} · ${piece.pages} 页`);
      }
      set({ running: false, message: `拆分好了：共 ${made.length} 份。`, results: made });
    } catch {
      set({ running: false, message: "拆分失败了：写不进资料库，这次一份文件都没生成。" });
    }
  },

  extract: async (text) => {
    if (get().running) return;
    const doc = useDoc.getState();
    const bytes = currentBytes();
    if (!doc.id || !bytes) {
      set({ message: "先打开要提取的那份文档。", results: [] });
      return;
    }
    const parsed = parseRanges(text, doc.pageCount);
    if (!parsed.ok) {
      set({ message: parsed.error, results: [] });
      return;
    }
    const guarded = virtualGuard(doc.aliases, "提取");
    if (guarded) {
      set({ message: guarded, results: [] });
      return;
    }
    set({ running: true, done: 0, total: 0, message: "", results: [] });
    cancelled = false;
    try {
      const indexes = collectIndexes(doc.pageOrder, parsed.ranges);
      const snap: DocSnapshot = {
        bytes,
        order: doc.pageOrder,
        rotations: doc.rotations,
        ink: doc.ink,
        objects: doc.objects,
      };
      const src = await loadSource(bytes);
      const label = parsed.ranges.map(rangeLabel).join("、");
      const base = stripPdf(doc.title);
      const piece = await buildPiece(src, snap, indexes, `${base} 提取 第${label}页`, {
        onProgress: (done, total) => set({ done, total }),
        isCancelled: () => cancelled,
      });
      if (!piece) {
        set({ running: false, message: "已取消：这次一份文件都没生成。" });
        return;
      }
      const entry = await createDoc(piece.name, piece);
      set({
        running: false,
        message: entry
          ? `提取好了：${piece.pages} 页，存成「${entry.fileName}」。原来的那份没动。`
          : "提取出来了，但写进资料库失败。",
        results: entry ? [`${entry.fileName} · ${piece.pages} 页`] : [],
      });
    } catch {
      set({ running: false, message: "提取失败了：写不进资料库，这次一份文件都没生成。" });
    }
  },
}));

/** 数一份 PDF 的页数（跟 library.countPages 一样，这里内联一份免得再走动态 import）。 */
async function countOf(bytes: Uint8Array): Promise<number> {
  try {
    const pdf = await loadSource(bytes);
    return pdf.getPageCount();
  } catch {
    return 0;
  }
}
