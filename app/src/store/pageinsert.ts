// 插入空白页：和删页、复制页、转 90° 走同一套写盘（先写 .tmp 再改名），
// 撤销/重做把字节整份写回去，所以「插一张」在撤销栈里是一步，不是 N 步。
//
// 关键一条：插进去以后，后面的页键整体后移 count 位（键就是原件里第几页，从 0 数）。
// 笔迹、批注跟着页走，新页拿空出来的那几个键 —— 这样绝不会串页（第 15 轮的坑）。
import { PDFDocument } from "pdf-lib";
import type { Rotation } from "../ink/coords";
import type { InkBook, PageBox } from "../ink/types";
import type { PageObject } from "../objects/types";
import { buildNotePdf, mediaBox } from "../note/notePdf";
import { joinPath, writeBinary } from "../platform/files";
import { openPdf, closePdf, type OpenedPdf } from "../pdf/document";
import { currentBytes, currentOpened, setSession } from "../pdf/session";
import { useFeedback } from "../ui/feedback";
import { saveObjects } from "./annotationFiles";
import type { DocState } from "./doc";
import { noteSpecOfInsert, readInsertSpec, type InsertSpec } from "./insertSpec";
import { useLibrary } from "./library";
import { clampPage } from "./pagedata";
import { shiftAliases, type AliasMap, type RotMap } from "./vpages";

export interface InsertTarget {
  /** 插在屏幕第 displayAt 张之前（0 = 最前面，pageCount = 末尾）。 */
  displayAt: number;
  /** 插几张，1~50。 */
  count: number;
  /** 纸型、方向、背景。 */
  spec: InsertSpec;
}

export interface InsertContext {
  get: () => DocState;
  set: (patch: Partial<DocState> | ((s: DocState) => Partial<DocState>)) => void;
  pushHistory: (label: string, undo: () => void, redo: () => void) => void;
}

/** 第 at 条及以后的键整体后移 count 位：插进来的页占 at … at+count-1。 */
export function shiftKeys<T>(book: Record<number, T>, at: number, count: number): Record<number, T> {
  const out: Record<number, T> = {};
  for (const [raw, value] of Object.entries(book)) {
    const n = Number(raw);
    if (!Number.isFinite(n)) continue;
    // 复制页的键是负数，原件页号没变，所以它自己的键一个都不动（原来这里会把负数键整条丢掉）。
    out[n < 0 ? n : n >= at ? n + count : n] = value;
  }
  return out;
}

/** 按页号排的数组：在第 at 个位置塞进 count 份同样的值，后面的往后挪。 */
export function insertAt<T>(list: T[], at: number, count: number, value: () => T): T[] {
  return [...list.slice(0, at), ...Array.from({ length: count }, value), ...list.slice(at)];
}

interface Side {
  bytes: Uint8Array;
  opened: OpenedPdf;
  order: number[];
  sizes: PageBox[];
  rotations: Rotation[];
  ink: InkBook;
  objects: Record<number, PageObject[]>;
  aliases: AliasMap;
  vRots: RotMap;
  page: number;
}

/** 一次只插一次：连点两下不会算出两份不同的盘上状态。 */
let busy = false;

export function makeInsertAction({ get, set, pushHistory }: InsertContext): Pick<DocState, "insertBlankPages"> {
  return {
    insertBlankPages: async (target) => {
      if (busy) return null;
      const s = get();
      const bytes = currentBytes();
      const opened = currentOpened();
      if (!s.id || !bytes || !opened) return null;
      // 先记住「这是哪一份」：下面全是 await，回来要确认还在同一份文档上。
      const id = s.id;
      const count = Math.min(50, Math.max(1, Math.round(Number(target.count) || 1)));
      const order = s.pageOrder;
      const displayAt = Math.min(Math.max(0, Math.round(Number(target.displayAt) || 0)), order.length);
      // 「屏幕第 displayAt 张之前」= 原件里第几页之前：末尾追加就接在最后一页后面。
      // 那一张要是复制出来的页（负数键），就插在它借用的原件页后面。
      const anchor = displayAt >= order.length ? s.sizes.length : order[displayAt];
      const at = Number.isInteger(anchor) && anchor >= 0 ? anchor : s.physOf(anchor) + 1;
      const noteSpec = noteSpecOfInsert(readInsertSpec(target.spec));
      const box = mediaBox(noteSpec);

      // 1) 先在内存里把新 PDF 做出来，页数对不上就什么都不动。
      let grown: Uint8Array;
      let reopened: OpenedPdf;
      try {
        const blank = await buildNotePdf(noteSpec);
        const pdf = await PDFDocument.load(bytes, { ignoreEncryption: true });
        const sheet = await PDFDocument.load(blank);
        for (let i = 0; i < count; i++) {
          const [copy] = await pdf.copyPages(sheet, [0]);
          pdf.insertPage(Math.min(at + i, pdf.getPageCount()), copy);
        }
        grown = await pdf.save();
        reopened = await openPdf(grown);
      } catch {
        useFeedback.getState().toast("插不进去：PDF 打不开或者空白页生成失败，原来的文件没动。", "error");
        return null;
      }

      // 页序：原有键整体后移（>= at 的 +count），再把新页的键塞到 displayAt 那个位置。
      const shifted = order.map((k) => (k >= at ? k + count : k));
      const fresh = Array.from({ length: count }, (_one, i) => at + i);

      const after: Side = {
        bytes: grown,
        opened: reopened,
        order: [...shifted.slice(0, displayAt), ...fresh, ...shifted.slice(displayAt)],
        sizes: insertAt(s.sizes, at, count, () => ({ ...box })),
        rotations: insertAt(s.rotations, at, count, () => 0 as Rotation),
        ink: shiftKeys(s.ink, at, count),
        objects: shiftKeys(s.objects, at, count),
        aliases: shiftAliases(s.aliases, at, count),
        vRots: s.vRots,
        page: displayAt + 1,
      };
      // 页序里除了原件页还有复制页（负数键），所以拿「原件页的个数」对页数。
      const physical = after.order.filter((k) => k >= 0).length;
      if (reopened.doc.numPages !== physical) {
        useFeedback.getState().toast("插不进去：生成出来的页数和页序对不上，原来的文件没动。", "error");
        return null;
      }

      const before: Side = {
        bytes,
        opened,
        order: s.pageOrder,
        sizes: s.sizes,
        rotations: s.rotations,
        ink: s.ink,
        objects: s.objects,
        aliases: s.aliases,
        vRots: s.vRots,
        page: s.currentPage,
      };
      const folder = useLibrary.getState().docFolder(id);
      const pdfPath = joinPath(folder, "原文.pdf");

      /** 页序、页数、方向、笔迹、批注、当前页一起换掉 —— 盘上和界面上永远是同一份。 */
      const paint = (side: Side) => {
        set({
          pageOrder: side.order,
          pageCount: side.order.length,
          sizes: side.sizes,
          rotations: side.rotations,
          ink: side.ink,
          objects: side.objects,
          aliases: side.aliases,
          vRots: side.vRots,
          currentPage: clampPage(side.page, side.order.length),
          selected: null,
          viewReady: false,
          layoutTick: get().layoutTick + 1,
          revision: get().revision + 1,
          dirty: get().dirty + 1,
        });
      };

      /** 盘上跟着走：PDF 字节、笔迹、批注、library.json 的页数/页序/方向/复制页别名。 */
      const persist = async (side: Side, what: string) => {
        try {
          await writeBinary(pdfPath, side.bytes);
          if (get().id === id) {
            setSession(side.opened, side.bytes);
          } else {
            // 写盘期间换了文档：字节已经进了它自己的文件夹，但绝不能把全局会话换成旧文档，
            // 否则新文档之后画的和存的都读着旧文档的页面。
            console.warn("[页操作] 落盘期间换了文档，不改当前 PDF 会话");
            if (currentOpened() !== side.opened) void closePdf(side.opened.doc);
          }
          await useLibrary.getState().saveInk(id, side.ink);
          await saveObjects(id, side.objects);
          await useLibrary.getState().updateEntry(id, {
            pageCount: side.order.length,
            pageOrder: side.order,
            rotations: side.rotations.slice(),
            aliases: side.aliases,
            vRots: side.vRots,
          });
        } catch {
          useFeedback.getState().toast(`${what}没写进磁盘：原文.pdf 可能还是原来的页数。`, "error");
        }
      };

      // 2) 写盘成功才改界面：写不进去就当没插过。
      // 插页是异步的：等它算完用户可能已经切到别的文档了，那就当这次插入没发生。
      if (get().id !== id) {
        console.warn("[页操作] 插页算完时已经切到别的文档，丢弃这次结果");
        void closePdf(reopened.doc);
        return null;
      }
      busy = true;
      try {
        await writeBinary(pdfPath, grown);
      } catch {
        busy = false;
        useFeedback.getState().toast("插不进去：写不进文档文件夹，原来的 PDF 没动。", "error");
        return null;
      }
      busy = false;
      if (get().id !== id) {
        console.warn("[页操作] 插页写盘后已经切到别的文档，不再改当前画面");
        void closePdf(reopened.doc);
        return null;
      }
      setSession(reopened, grown);
      paint(after);
      await persist(after, "插页");

      // 落盘也要几百毫秒（25MB 教材更久）：这一段又开了一次窗口，用户可能已经切走了。
      // 切走了就绝不许把这条命令压进「现在这份文档」的栈 —— 它的 undo 是 paint(before)，会把旧页面贴到新文档上。
      if (get().id !== id) {
        console.warn("[页操作] 插页落盘后已经切到别的文档，这次不进撤销栈");
        return null;
      }

      pushHistory(
        count > 1 ? `插入 ${count} 张空白页` : "插入空白页",
        () => {
          paint(before);
          void persist(before, "撤销插页");
        },
        () => {
          paint(after);
          void persist(after, "重做插页");
        },
      );
      return displayAt + 1;
    },
  };
}
