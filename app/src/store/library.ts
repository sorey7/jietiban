// 资料库：目录结构、library.json、settings.json 都在这里读写。
// 所有落盘都经过 Rust 命令，而且是「先写临时文件再改名」，断电不会写坏半个文件。
import { create } from "zustand";
import {
  baseName,
  defaultLibraryDir,
  ensureDir,
  exists,
  joinPath,
  pickFolder,
  readAppState,
  readBinary,
  readText,
  sweepTemp,
  writeAppState,
  writeBinary,
  writeText,
} from "../platform/files";
import { defaultSettings } from "./settingsSchema";
import { DEFAULT_SHORTCUTS } from "./shortcuts";
import type { PickedFile } from "../platform/files";

export interface LibraryEntry {
  id: string;
  fileName: string;
  pageCount: number;
  tags: string[];
  lastPage: number;
  addedAt: number;
  modifiedAt: number;
  /**
   * 打开时那份 PDF 在盘上的位置。有它，点「保存」才知道该往哪个文件里写；
   * 同一份文件再打开时也靠它认出「这是原来那份」，笔记才接得上。
   * 从预览环境拖进来的是 memory:// 地址，没有真实路径，这一项就没有。
   */
  sourcePath?: string;
  /**
   * 屏幕上的页序（原件页码的排列）。删过页、拖动调过顺序才会有，
   * 没有这一项就是 0,1,2…（和原件一样）。
   */
  pageOrder?: number[];
  /**
   * 每页转了多少度，按原件页号一页一个（0/90/180/270）。
   * 转 90° 只改屏幕和导出，不改原文.pdf 里的页字典，所以角度记在这里，
   * 重开文档时按它把纸和笔迹一起摆回横的。
   */
  rotations?: number[];
  /**
   * 复制出来的页：负数页键 → 借用的原件页号（见 store/vpages.ts）。
   * 复制页不重写 PDF，题面是借原件那一页来显示的，所以必须把它记下来，
   * 否则关掉重开这一页就没了。
   */
  aliases?: Record<number, number>;
  /** 复制出来的页各自的方向（原件页的角度仍在 rotations 里）。 */
  vRots?: Record<number, number>;
}

export interface LibraryFile {
  version: 1;
  entries: LibraryEntry[];
}

export type LibraryStatus = "idle" | "needRoot" | "ready" | "error";

interface LibraryState {
  status: LibraryStatus;
  root: string;
  entries: LibraryEntry[];
  message: string;
  init: () => Promise<void>;
  chooseRoot: (suggested?: string) => Promise<boolean>;
  importFiles: (files: PickedFile[]) => Promise<LibraryEntry[]>;
  updateEntry: (id: string, patch: Partial<LibraryEntry>) => Promise<void>;
  setTags: (id: string, tags: string[]) => Promise<void>;
  removeEntry: (id: string) => Promise<void>;
  renameEntry: (id: string, name: string) => Promise<void>;
  saveSettings: (values: Record<string, unknown>) => Promise<void>;
  loadSettings: () => Promise<Record<string, unknown> | null>;
  saveInk: (id: string, pages: unknown) => Promise<void>;
  loadInk: (id: string) => Promise<Record<string, unknown> | null>;
  docFolder: (id: string) => string;
  libraryFilePath: () => string;
}

export const DOCS_FOLDER = "文档";

/** 从盘上读回来的「按页键存的数」：键必须是整数，值也必须是数（坏的整条丢掉）。 */
function parseKeyedNumbers(raw: unknown): Record<number, number> | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const out: Record<number, number> = {};
  let any = false;
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    const at = Number(key);
    const num = Number(value);
    if (!Number.isInteger(at) || !Number.isFinite(num)) continue;
    out[at] = num;
    any = true;
  }
  return any ? out : undefined;
}

function stampId(): string {
  const d = new Date();
  const p = (n: number, len = 2) => String(n).padStart(len, "0");
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(
    d.getMinutes(),
  )}${p(d.getSeconds())}-${p(d.getMilliseconds(), 3)}`;
}

function parseLibrary(raw: string | null): LibraryFile {
  if (!raw) return { version: 1, entries: [] };
  try {
    const data = JSON.parse(raw) as LibraryFile;
    if (!data || !Array.isArray(data.entries)) return { version: 1, entries: [] };
    return {
      version: 1,
      entries: data.entries.map((e) => ({
        id: String(e.id),
        fileName: String(e.fileName ?? "未命名"),
        pageCount: Number(e.pageCount ?? 0),
        tags: Array.isArray(e.tags) ? e.tags.map(String) : [],
        lastPage: Number(e.lastPage ?? 1),
        addedAt: Number(e.addedAt ?? Date.now()),
        modifiedAt: Number(e.modifiedAt ?? Date.now()),
        // 原文件位置：只有桌面版打开真实文件才有。
        sourcePath: typeof e.sourcePath === "string" && e.sourcePath ? e.sourcePath : undefined,
        // 删过页、拖动调过顺序才有这一项；别在这一步把它丢了。
        // 复制出来的页是负数页键，也要留着（load 时再拿 aliases 校验，坏数据退回 identity）。
        pageOrder: Array.isArray(e.pageOrder)
          ? e.pageOrder.map(Number).filter((n) => Number.isInteger(n))
          : undefined,
        // 每页的方向：只有转过 90° 的页才写进来，没有就是全 0。
        rotations: Array.isArray(e.rotations)
          ? e.rotations.map((n) => {
              const v = Number(n) % 360;
              return v === 90 || v === 180 || v === 270 ? v : 0;
            })
          : undefined,
        // 复制页：负数页键 → 借的原件页号；读的时候只做形状检查，范围在 store/doc.ts 的 load 里核。
        aliases: parseKeyedNumbers(e.aliases),
        vRots: parseKeyedNumbers(e.vRots),
      })),
    };
  } catch {
    return { version: 1, entries: [] };
  }
}

/**
 * 写 library.json 之前先读一眼盘上的条目（S15 多窗口）。
 *
 * 原来 updateEntry / removeEntry / importFiles 都是拿内存里的整份列表直接覆盖，
 * 两个窗口各自回写时，后写的会把前一个刚加的条目抹掉（实测：两实例各导入一次，
 * 最后只剩最后一次写的那些）。改成「以盘上为准 + 只动自己要动的那一条」，
 * 丢条目的窗口从「整份覆盖」缩到「两次写之间不足一毫秒」。
 *
 * 读坏了 / 盘上没有条目时返回 null，调用方退回内存里的，绝不拿空表去写。
 */
async function readDiskEntries(root: string): Promise<LibraryEntry[] | null> {
  if (!root) return null;
  try {
    const raw = await readText(joinPath(root, "library.json"));
    if (!raw) return null;
    const file = parseLibrary(raw);
    return file.entries.length > 0 ? file.entries : null;
  } catch {
    return null;
  }
}

export const useLibrary = create<LibraryState>((set, get) => ({
  status: "idle",
  root: "",
  entries: [],
  message: "",

  libraryFilePath: () => joinPath(get().root, "library.json"),

  docFolder: (id) => joinPath(get().root, DOCS_FOLDER, id),

  init: async () => {
    const state = await readAppState();
    const root = state.libraryRoot ?? "";
    if (!root) {
      set({ status: "needRoot", message: "" });
      return;
    }
    await ensureDir(joinPath(root, DOCS_FOLDER));
    const file = parseLibrary(await readText(joinPath(root, "library.json")));
    set({ status: "ready", root, entries: file.entries });
    const settingsRaw = await readText(joinPath(root, "settings.json"));
    if (!settingsRaw) {
      const base = defaultSettings();
      base.shortcuts = { ...DEFAULT_SHORTCUTS };
      base.libraryRoot = root;
      await writeText(joinPath(root, "settings.json"), JSON.stringify(base, null, 2));
    }
  },

  chooseRoot: async (suggested) => {
    const fallback = suggested || (await defaultLibraryDir());
    let picked: string | null = null;
    try {
      picked = await pickFolder(fallback);
    } catch {
      picked = null;
    }
    const root = picked || fallback;
    await ensureDir(root);
    await ensureDir(joinPath(root, DOCS_FOLDER));
    const libPath = joinPath(root, "library.json");
    if (!(await exists(libPath))) {
      const empty: LibraryFile = { version: 1, entries: [] };
      await writeText(libPath, JSON.stringify(empty, null, 2));
    }
    const settingsPath = joinPath(root, "settings.json");
    if (!(await exists(settingsPath))) {
      const base = defaultSettings();
      base.shortcuts = { ...DEFAULT_SHORTCUTS };
      base.libraryRoot = root;
      await writeText(settingsPath, JSON.stringify(base, null, 2));
    }
    await writeAppState({ libraryRoot: root });
    const file = parseLibrary(await readText(libPath));
    set({ status: "ready", root, entries: file.entries, message: "" });
    return true;
  },

  importFiles: async (files) => {
    const root = get().root;
    if (!root) return [];
    const created: LibraryEntry[] = [];
    // 以盘上的为准：另一个窗口可能刚加了一份，别把它抹掉。
    const entries = [...((await readDiskEntries(root)) ?? get().entries)];
    for (const file of files) {
      const path = realPath(file.path);
      // 同一份文件又被打开一次：接着原来那一条写。否则每打开一次就多一堆副本，
      // 笔记也会分成好几堆，老师会以为「上次写的没了」。
      const reuse = path ? entries.find((e) => samePath(e.sourcePath, path)) : undefined;
      if (reuse) {
        // 版本目录里的半截 .tmp（快照抄到一半被关机/被杀）：每次打开这份文档都顺手清一次。
        // 放在这里的原因：importFiles 是**所有打开方式**的必经之处 ——
        // 「最近文档」卡片走 openFromLibrary、双击 PDF / 「打开文件」走 openFiles，两条都经过它。
        // 只挂在 openFromLibrary 上时，双击打开就清不掉（本班 V6 实测踩到过）。
        void sweepTemp(joinPath(root, DOCS_FOLDER, reuse.id, "版本"));
        created.push(reuse);
        continue;
      }
      const id = stampId();
      const folder = joinPath(root, DOCS_FOLDER, id);
      await ensureDir(folder);
      await ensureDir(joinPath(folder, "缩略图"));
      await ensureDir(joinPath(folder, "历史"));
      await writeBinary(joinPath(folder, "原文.pdf"), file.bytes);
      const inkPath = joinPath(folder, "笔迹.json");
      if (!(await exists(inkPath))) {
        await writeText(inkPath, JSON.stringify({ version: 1, pages: {} }, null, 2));
      }
      const pages = await countPages(file.bytes);
      const entry: LibraryEntry = {
        id,
        fileName: baseName(file.name),
        pageCount: pages,
        tags: [],
        lastPage: 1,
        addedAt: Date.now(),
        modifiedAt: Date.now(),
        sourcePath: path,
      };
      entries.unshift(entry);
      created.push(entry);
    }
    set({ entries });
    await writeText(joinPath(root, "library.json"), JSON.stringify({ version: 1, entries }, null, 2));
    return created;
  },

  updateEntry: async (id, patch) => {
    const root = get().root;
    if (!root) return;
    const base = (await readDiskEntries(root)) ?? get().entries;
    const entries = base.map((e) => (e.id === id ? { ...e, ...patch, modifiedAt: Date.now() } : e));
    // 盘上已经没有这一条了（另一个窗口刚删掉）：按内存里的补回去，别静默丢。
    if (!entries.some((e) => e.id === id)) {
      const own = get().entries.find((e) => e.id === id);
      if (own) entries.unshift({ ...own, ...patch, modifiedAt: Date.now() });
    }
    set({ entries });
    await writeText(joinPath(root, "library.json"), JSON.stringify({ version: 1, entries }, null, 2));
  },

  /**
   * 只改这一条的标签。
   *
   * 为什么不直接用 updateEntry：它会把 modifiedAt 推到「现在」，而首页「最近打开」是按
   * modifiedAt 排的 —— 打一个标签就把这张卡跳到列表最前面，顺序全乱。
   * 标签是「资料库目录信息」，不是「这份文档又被改动了」，所以这里一个字都不动时间。
   *
   * 其余字段与顺序照原样保留：以盘上的条目为底（readDiskEntries），只 map 自己那一条，
   * 另一个窗口刚加的条目不会被内存里的旧表抹掉。
   */
  setTags: async (id, tags) => {
    const root = get().root;
    if (!root) return;
    const base = (await readDiskEntries(root)) ?? get().entries;
    const entries = base.map((e) => (e.id === id ? { ...e, tags: [...tags] } : e));
    set({ entries });
    await writeText(joinPath(root, "library.json"), JSON.stringify({ version: 1, entries }, null, 2));
  },

  removeEntry: async (id) => {
    const root = get().root;
    if (!root) return;
    const base = (await readDiskEntries(root)) ?? get().entries;
    const entries = base.filter((e) => e.id !== id);
    set({ entries });
    await writeText(joinPath(root, "library.json"), JSON.stringify({ version: 1, entries }, null, 2));
  },

  renameEntry: async (id, name) => {
    await get().updateEntry(id, { fileName: name });
  },

  saveSettings: async (values) => {
    const root = get().root;
    if (!root) return;
    await writeText(joinPath(root, "settings.json"), JSON.stringify(values, null, 2));
  },

  loadSettings: async () => {
    const root = get().root;
    if (!root) return null;
    const raw = await readText(joinPath(root, "settings.json"));
    if (!raw) return null;
    try {
      return JSON.parse(raw) as Record<string, unknown>;
    } catch {
      return null;
    }
  },

  saveInk: async (id, pages) => {
    const root = get().root;
    if (!root) return;
    await writeText(
      joinPath(root, DOCS_FOLDER, id, "笔迹.json"),
      JSON.stringify({ version: 1, pages }, null, 2),
    );
  },

  loadInk: async (id) => {
    const root = get().root;
    if (!root) return null;
    const raw = await readText(joinPath(root, DOCS_FOLDER, id, "笔迹.json"));
    if (!raw) return null;
    try {
      const data = JSON.parse(raw) as { pages?: Record<string, unknown> };
      return data.pages ?? {};
    } catch {
      return null;
    }
  },
}));

/** 只有桌面版打开的真实文件才有落盘路径；预览环境的 memory:// 地址不算。 */
function realPath(path: string | undefined): string | undefined {
  if (!path || path.startsWith("memory://")) return undefined;
  return path;
}

/** Windows 的路径不区分大小写，比较时统一一下。 */
export function samePath(a: string | undefined, b: string | undefined): boolean {
  if (!a || !b) return false;
  return a.replace(/\//g, "\\").toLowerCase() === b.replace(/\//g, "\\").toLowerCase();
}

/** 只数页数，不做完整渲染，导入很快。 */
export async function countPages(bytes: Uint8Array): Promise<number> {
  try {
    const { openPdf } = await import("../pdf/document");
    const opened = await openPdf(bytes);
    const n = opened.doc.numPages;
    await opened.doc.destroy();
    return n;
  } catch {
    return 0;
  }
}

/** 打开资料库里的一份文档，取出原件和笔迹。 */
export async function readDocumentFiles(id: string): Promise<{
  bytes: Uint8Array;
  pages: Record<string, unknown> | null;
}> {
  const { docFolder } = useLibrary.getState();
  const folder = docFolder(id);
  // 顺手清掉上次写盘没写完留下的 .<名字>.<数字>.tmp；清不掉也照常打开。
  void sweepTemp(folder);
  // 版本目录里也可能留下这种半截文件（快照抄到一半被杀），一并清掉。
  void sweepTemp(joinPath(folder, "版本"));
  const bytes = await readBinary(joinPath(folder, "原文.pdf"));
  const pages = await useLibrary.getState().loadInk(id);
  return { bytes, pages };
}
