// 标注收藏夹：一条标注（或一笔手写）连同样式和内容存进 收藏夹.json，
// 换一份文档、关掉程序再打开都还在。放回纸上时按原本的外框大小，落在这一页正中间。
import { create } from "zustand";
import { bytesToBase64, joinPath, readText, writeText } from "../platform/files";
import { useLibrary } from "./library";
import { useDoc } from "./doc";
import { loadObjects, readImageFile, saveImageFile } from "./annotationFiles";
import { makeId } from "../ink/geometry";
import type { Stroke } from "../ink/types";
import type { ObjBook, PageObject } from "../objects/types";
import { addObjectTo, commitInk } from "./objbatch";
import { favoriteFromObject, favoriteFromStrokes, objectFromFavorite, strokesFromFavorite, type FavItem } from "./favshape";
import { useFavHover } from "./favHover";

export const FAV_FILE = "收藏夹.json";
export const DEFAULT_GROUP = "默认分组";

interface FavFile {
  version: 1;
  groups: string[];
  items: FavItem[];
}

function root(): string {
  return useLibrary.getState().root;
}

function base64ToBytes(text: string): Uint8Array {
  const binary = atob(text);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

function parseFav(raw: string | null): FavFile {
  if (!raw) return { version: 1, groups: [DEFAULT_GROUP], items: [] };
  try {
    const data = JSON.parse(raw) as FavFile;
    const items = Array.isArray(data.items) ? data.items : [];
    const groups = Array.isArray(data.groups) && data.groups.length > 0 ? data.groups.map(String) : [DEFAULT_GROUP];
    return { version: 1, groups, items: items.filter((one) => one && one.id && one.kind) };
  } catch {
    return { version: 1, groups: [DEFAULT_GROUP], items: [] };
  }
}

interface FavState {
  loaded: boolean;
  groups: string[];
  items: FavItem[];
  message: string;
  load: () => Promise<void>;
  addFromObject: (obj: PageObject, group?: string) => Promise<FavItem | null>;
  addStroke: (stroke: Stroke, group?: string) => Promise<FavItem | null>;
  /** 一片（套索圈中的几笔）一起收进收藏夹，样式各带各的（S28-实现1）。 */
  addStrokes: (list: Stroke[], group?: string) => Promise<FavItem | null>;
  remove: (id: string) => Promise<void>;
  moveTo: (id: string, group: string) => Promise<void>;
  addGroup: (name: string) => Promise<boolean>;
  renameGroup: (from: string, to: string) => Promise<boolean>;
  removeGroup: (name: string) => Promise<void>;
  place: (id: string) => Promise<string | null>;
  /** 放到某一页的 (x, y)：**左上角落在 (x, y)**、原尺寸（插32）。 */
  placeAt: (id: string, pageKey: number, x: number, y: number) => Promise<string | null>;
}

export const useFavorites = create<FavState>((set, get) => {
  /** 任何写操作之前先确保盘上的收藏已经读进来了，否则会把别人的收藏整份覆盖掉。 */
  const ensure = async () => {
    if (!get().loaded) await get().load();
  };

  const save = async (next: { groups: string[]; items: FavItem[] }) => {
    set({ groups: next.groups, items: next.items });
    if (!root()) return;
    const file: FavFile = { version: 1, groups: next.groups, items: next.items };
    await writeText(joinPath(root(), FAV_FILE), JSON.stringify(file, null, 2));
  };

  /** 真正把一条收藏放到 pageKey 页的 (x,y)（左上角）；place 与 placeAt 共用这一段。 */
  const dropItem = async (id: string, pageKey: number, x: number, y: number): Promise<string | null> => {
    await ensure();
    const item = get().items.find((one) => one.id === id);
    const doc = useDoc.getState();
    if (!item) return null;
    if (!doc.id) {
      set({ message: "先打开一份文档再放。" });
      return null;
    }
    if (!Number.isFinite(pageKey) || !Number.isFinite(x) || !Number.isFinite(y)) return null;
    if (!doc.sizeOfKey(pageKey)) return null;
    const target = { x, y, w: item.box.w, h: item.box.h };

    if (item.kind === "stroke") {
      // 一片几笔就还几笔，全部装进**同一条** commitInk —— 按一次 Ctrl+Z 整片一起消失。
      const list = strokesFromFavorite(item, target);
      if (list.length === 0) return null;
      const now = useDoc.getState();
      const beforeInk = now.ink;
      const afterInk = { ...beforeInk, [pageKey]: [...(beforeInk[pageKey] ?? []), ...list] };
      commitInk("放入收藏", beforeInk, afterInk);
    } else {
      let usable = item;
      if (item.kind === "image") {
        const data = typeof item.content.data === "string" ? item.content.data : "";
        if (!data) {
          set({ message: "这条收藏没带图片原始字节，放不上去。" });
          return null;
        }
        const mime = typeof item.style.mime === "string" ? item.style.mime : "image/png";
        const file = await saveImageFile(doc.id, base64ToBytes(data), mime, makeId());
        usable = { ...item, content: { ...item.content, file } };
      }
      const obj = objectFromFavorite(usable, target);
      if (!obj) return null;
      // 不选中（不弹属性条，也不打断连续放置）。
      addObjectTo(pageKey, obj, "放入收藏", false);
    }
    const order = useDoc.getState().pageOrder;
    const at = order.indexOf(pageKey);
    set({ message: `「${item.name}」放到第 ${at >= 0 ? at + 1 : useDoc.getState().currentPage} 页了。` });
    return item.name;
  };

  return {
    loaded: false,
    groups: [DEFAULT_GROUP],
    items: [],
    message: "",

    load: async () => {
      if (!root()) {
        set({ loaded: true });
        return;
      }
      const file = parseFav(await readText(joinPath(root(), FAV_FILE)));
      set({ loaded: true, groups: file.groups, items: file.items });
    },

    addFromObject: async (obj, group) => {
      await ensure();
      const doc = useDoc.getState();
      let data: string | undefined;
      if (obj.kind === "image" && doc.id) {
        const img = await readImageFile(doc.id, obj.file);
        if (img) data = bytesToBase64(img.bytes);
      }
      const item = favoriteFromObject(obj, group ?? DEFAULT_GROUP, data);
      const groups = get().groups.includes(item.group) ? get().groups : [...get().groups, item.group];
      await save({ groups, items: [item, ...get().items] });
      set({ message: `「${item.name}」存进收藏夹了。` });
      return item;
    },

    addStroke: async (stroke, group) => get().addStrokes([stroke], group),

    addStrokes: async (list, group) => {
      await ensure();
      const live = list.filter((one) => one && one.points.length > 0);
      if (live.length === 0) return null;
      const item = favoriteFromStrokes(live, group ?? DEFAULT_GROUP);
      const groups = get().groups.includes(item.group) ? get().groups : [...get().groups, item.group];
      await save({ groups, items: [item, ...get().items] });
      set({ message: `「${item.name}」存进收藏夹了。` });
      return item;
    },

    remove: async (id) => {
      await ensure();
      await save({ groups: get().groups, items: get().items.filter((one) => one.id !== id) });
      set({ message: "这一条从收藏夹里删掉了，已经放到纸上的不受影响。" });
    },

    moveTo: async (id, group) => {
      await ensure();
      const groups = get().groups.includes(group) ? get().groups : [...get().groups, group];
      await save({
        groups,
        items: get().items.map((one) => (one.id === id ? { ...one, group } : one)),
      });
    },

    addGroup: async (name) => {
      await ensure();
      const trimmed = name.trim();
      if (!trimmed) {
        set({ message: "分组名不能是空的。" });
        return false;
      }
      if (get().groups.includes(trimmed)) {
        set({ message: `已经有一个叫「${trimmed}」的分组了。` });
        return false;
      }
      await save({ groups: [...get().groups, trimmed], items: get().items });
      set({ message: `新建分组「${trimmed}」。` });
      return true;
    },

    renameGroup: async (from, to) => {
      await ensure();
      const trimmed = to.trim();
      if (!trimmed) {
        set({ message: "分组名不能是空的。" });
        return false;
      }
      if (from === trimmed) return true;
      if (get().groups.includes(trimmed)) {
        set({ message: `已经有一个叫「${trimmed}」的分组了。` });
        return false;
      }
      await save({
        groups: get().groups.map((one) => (one === from ? trimmed : one)),
        items: get().items.map((one) => (one.group === from ? { ...one, group: trimmed } : one)),
      });
      set({ message: `分组「${from}」改名叫「${trimmed}」。` });
      return true;
    },

    removeGroup: async (name) => {
      await ensure();
      if (name === DEFAULT_GROUP) {
        set({ message: "默认分组删不掉。" });
        return;
      }
      await save({
        groups: get().groups.filter((one) => one !== name),
        items: get().items.map((one) => (one.group === name ? { ...one, group: DEFAULT_GROUP } : one)),
      });
      set({ message: `分组「${name}」删掉了，里面的收藏移到默认分组。` });
    },

    /** 把收藏里那一条摆到当前页正中间（一条撤销，label「放入收藏」）。 */
    place: async (id) => {
      await ensure();
      const item = get().items.find((one) => one.id === id);
      const doc = useDoc.getState();
      if (!item) return null;
      if (!doc.id) {
        set({ message: "先打开一份文档再放。" });
        return null;
      }
      const key = doc.pageKeyAt(doc.currentPage - 1);
      const box = doc.sizeOfKey(key);
      if (!box) return null;
      const x = Math.round((box.width - item.box.w) / 2);
      const y = Math.round((box.height - item.box.h) / 2);
      return dropItem(id, key, x, y);
    },

    /** 左上角落在 (x, y)、按收藏时的外框原尺寸放到 pageKey 那一页（插32）。 */
    placeAt: async (id, pageKey, x, y) => {
      const name = await dropItem(id, pageKey, x, y);
      if (name === null) {
        if (!get().items.some((one) => one.id === id)) useFavHover.getState().end();
        return null;
      }
      // 放完按弹窗勾选收尾：不勾 = 退出悬停（原工具因从未改过而自动还在手里）；勾 = 继续悬着。
      if (!useFavHover.getState().keep) useFavHover.getState().end();
      return name;
    },
  };
});

/** 打开文档时顺手把这一份的批注读一遍（收藏夹里「存这一条」要知道纸上有什么）。 */
export async function objectsOfDocument(docId: string): Promise<ObjBook> {
  return loadObjects(docId);
}
