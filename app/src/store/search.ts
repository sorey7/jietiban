// 搜索结果的状态：查询、命中的位置、当前是第几条。
// 一页一页按顺序找，边找边报进度；老师随时可以按「停止」把这一轮停掉。
import { create } from "zustand";
import { currentDoc } from "../pdf/session";
import { findInPage, readPageText, type Hit } from "../pdf/search";
import { useDoc } from "./doc";

interface SearchState {
  query: string;
  hits: Hit[];
  byPage: Record<number, Hit[]>;
  active: number;
  running: boolean;
  scanned: number;
  total: number;
  cancelled: boolean;
  run: (query: string) => Promise<void>;
  cancel: () => void;
  setActive: (index: number) => void;
  step: (delta: number) => void;
  clear: () => void;
}

function group(hits: Hit[]): Record<number, Hit[]> {
  const out: Record<number, Hit[]> = {};
  for (const hit of hits) {
    (out[hit.page] ??= []).push(hit);
  }
  return out;
}

/** 停下来的请求：放在 store 外面，逐页的循环每页看一眼。 */
let stopFlag = false;

/** 让出一帧给界面：不这样的话九十页连着扫时进度条不会动，看着像卡死。 */
function breathe(): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, 0));
}

export const useSearch = create<SearchState>((set, get) => ({
  query: "",
  hits: [],
  byPage: {},
  active: -1,
  running: false,
  scanned: 0,
  total: 0,
  cancelled: false,

  run: async (query) => {
    const needle = query.trim();
    const doc = currentDoc();
    const pageCount = useDoc.getState().pageCount;
    if (!doc || !needle) {
      set({ query: needle, hits: [], byPage: {}, active: -1, running: false, scanned: 0, cancelled: false });
      return;
    }
    stopFlag = false;
    set({
      query: needle,
      hits: [],
      byPage: {},
      active: -1,
      running: true,
      scanned: 0,
      total: pageCount,
      cancelled: false,
    });
    const found: Hit[] = [];
    let id = 0;
    for (let page = 1; page <= pageCount; page++) {
      // 换了关键词，或者按了「停止」，这一轮就到此为止。
      if (get().query !== needle) return;
      if (stopFlag) {
        set({ hits: found, byPage: group(found), active: found.length ? 0 : -1, running: false, cancelled: true });
        if (found.length) useDoc.getState().setCurrentPage(found[0].page);
        return;
      }
      try {
        const pt = await readPageText(doc, page);
        for (const hit of findInPage(pt, needle)) {
          found.push({ ...hit, id: id++ });
        }
      } catch {
        // 某一页取文字失败（扫描件没有文字层）就跳过，不影响别的页
      }
      set({ scanned: page });
      // 每页都把结果先摆出来一部分，边扫边能看到找到的，不用等全部扫完。
      if (found.length > 0) set({ hits: [...found], byPage: group(found) });
      await breathe();
    }
    set({
      hits: found,
      byPage: group(found),
      active: found.length ? 0 : -1,
      running: false,
      cancelled: false,
    });
    if (found.length) useDoc.getState().setCurrentPage(found[0].page);
  },

  cancel: () => {
    stopFlag = true;
    set({ cancelled: true });
  },

  setActive: (index) => {
    const { hits } = get();
    if (index < 0 || index >= hits.length) return;
    set({ active: index });
    useDoc.getState().setCurrentPage(hits[index].page);
  },

  step: (delta) => {
    const { hits, active } = get();
    if (hits.length === 0) return;
    const next = (active + delta + hits.length) % hits.length;
    get().setActive(next);
  },

  clear: () =>
    set({
      query: "",
      hits: [],
      byPage: {},
      active: -1,
      running: false,
      scanned: 0,
      total: 0,
      cancelled: false,
    }),
}));
