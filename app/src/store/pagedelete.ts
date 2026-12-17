// 删页：和「复制页」「转 90°」走同一套写盘（先写 .tmp 再改名），撤销/重做把字节整份写回去。
// 删掉一页以后，后面的页键整体前移一位：笔迹、批注跟着页走，
// 盘上不会留下指向一张已经不存在的页的死数据（不然下次复制页正好捡起来，就串页了）。
import { PDFDocument } from "pdf-lib";
import type { Rotation } from "../ink/coords";
import type { InkBook, PageBox } from "../ink/types";
import type { PageObject } from "../objects/types";
import { joinPath, writeBinary } from "../platform/files";
import { openPdf, closePdf, type OpenedPdf } from "../pdf/document";
import { currentBytes, currentOpened, setSession } from "../pdf/session";
import { useFeedback } from "../ui/feedback";
import { saveObjects } from "./annotationFiles";
import type { DocState } from "./doc";
import { useLibrary } from "./library";
import { clampPage, planRemove } from "./pagedata";
import { dropAlias, virtualsOf, type AliasMap, type RotMap } from "./vpages";

export interface DeleteContext {
  get: () => DocState;
  set: (patch: Partial<DocState> | ((s: DocState) => Partial<DocState>)) => void;
  pushHistory: (label: string, undo: () => void, redo: () => void) => void;
}

/** 删掉第 key 条以后，键大于它的整体前移一位（键就是 PDF 里第几页，从 0 数）。 */
export function dropKeyed<T>(book: Record<number, T>, key: number): Record<number, T> {
  const out: Record<number, T> = {};
  for (const [raw, value] of Object.entries(book)) {
    const n = Number(raw);
    if (!Number.isFinite(n) || n === key) continue;
    // 复制页的键是负数，永远排在原件页前面（key >= 0 时不会命中 n > key），原样留着。
    out[n > key ? n - 1 : n] = value;
  }
  return out;
}

/** 只把某个键从书里摘掉，别的键一个都不动（删复制页用：原件页号根本没变）。 */
export function removeKeyed<T>(book: Record<number, T>, key: number): Record<number, T> {
  const out: Record<number, T> = {};
  for (const [raw, value] of Object.entries(book)) {
    const n = Number(raw);
    if (!Number.isFinite(n) || n === key) continue;
    out[n] = value;
  }
  return out;
}

/** 同理，按页号排的数组：抽掉第 key 个，后面的往前挪。 */
export function dropAt<T>(list: T[], key: number): T[] {
  const next = list.slice();
  next.splice(key, 1);
  return next;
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

/** 一次只做一件删页，连点两下不会算出两份不同的盘上状态。 */
let busy = false;

export function makeDeleteAction({ get, set, pushHistory }: DeleteContext): Pick<DocState, "removePageAt"> {
  return {
    removePageAt: async (display) => {
      if (busy) return;
      const s = get();
      const bytes = currentBytes();
      const opened = currentOpened();
      if (!s.id || !bytes || !opened) return;
      const plan = planRemove(s.pageOrder, display, s.currentPage);
      if (!plan) return;
      const id = s.id;
      const key = s.pageKeyAt(display);

      const persistOrder = (order: number[], aliases: AliasMap, vRots: RotMap) =>
        useLibrary.getState().updateEntry(id, {
          pageCount: order.length,
          pageOrder: order,
          aliases,
          vRots,
        });

      // 复制页的笔迹也要跟着从 `笔迹.json` 里摘掉。只改内存不落盘的话，
      // 那个负数键的笔迹会留在盘上；而复制页的键是「不填洞」地往后发的，
      // 下次复制**又会拿到同一个键**，一重开就把这几笔旧笔迹带出来。
      const persistInk = (ink: InkBook) =>
        useLibrary
          .getState()
          .saveInk(id, ink)
          .catch(() => useFeedback.getState().toast("这一页的笔迹没写进磁盘。", "error"));

      // 删的是**复制出来的页**（负数键）：PDF 里根本没有这一页，不用动字节，
      // 把页序里的这一项、它的笔迹/批注/别名摘掉就行。原件页的键一个都不变。
      if (key < 0) {
        const after = {
          order: plan.order,
          ink: removeKeyed(s.ink, key),
          objects: removeKeyed(s.objects, key),
          aliases: removeKeyed(s.aliases, key),
          vRots: removeKeyed(s.vRots, key),
          page: plan.page,
        };
        const paint = (side: typeof after) =>
          set({
            pageOrder: side.order,
            pageCount: side.order.length,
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
        const before = {
          order: s.pageOrder,
          ink: s.ink,
          objects: s.objects,
          aliases: s.aliases,
          vRots: s.vRots,
          page: s.currentPage,
        };
        paint(after);
        void persistOrder(after.order, after.aliases, after.vRots).catch(() =>
          useFeedback.getState().toast("页数没写进资料库，下次打开可能少一页。", "error"),
        );
        void persistInk(after.ink);
        pushHistory(
          "删除页",
          () => {
            paint(before);
            void persistOrder(before.order, before.aliases, before.vRots).catch(() => undefined);
            void persistInk(before.ink);
          },
          () => {
            paint(after);
            void persistOrder(after.order, after.aliases, after.vRots).catch(() => undefined);
            void persistInk(after.ink);
          },
        );
        return;
      }

      // 删的是原件页，而复制页正借着它的题面：不能删——删了那一页的题面就没了。
      // （复制页的题面不是一张图，它是「借」原件那一页来显示的。）
      const borrowed = virtualsOf(s.aliases, key);
      if (borrowed.length > 0) {
        const where = borrowed
          .map((one) => plan.order.indexOf(one) + 1)
          .filter((n) => n > 0)
          .join("、");
        useFeedback
          .getState()
          .toast(
            `第 ${display + 1} 页的题面被复制出来的第 ${where || "?"} 页借着，先删掉那一页再来删这一页。`,
            "warn",
          );
        return;
      }

      const after: Side = {
        bytes,
        opened,
        order: plan.order.map((k) => (k > key ? k - 1 : k)),
        sizes: dropAt(s.sizes, key),
        rotations: dropAt(s.rotations, key),
        ink: dropKeyed(s.ink, key),
        objects: dropKeyed(s.objects, key),
        aliases: dropAlias(s.aliases, key),
        vRots: s.vRots,
        page: plan.page,
      };

      // 1) 先在内存里把新的 PDF 做出来，确认页数对得上，再动盘。
      let shrunk: Uint8Array;
      let reopened: OpenedPdf;
      try {
        const pdf = await PDFDocument.load(bytes, { ignoreEncryption: true });
        pdf.removePage(key);
        shrunk = await pdf.save();
        reopened = await openPdf(shrunk);
      } catch {
        useFeedback.getState().toast("删不掉这一页：PDF 打不开或者生成失败，原来的文件没动。", "error");
        return;
      }
      // 页序里除了原件页还有复制页（负数键），所以拿「原件页的个数」对页数，不能拿 order.length。
      const physical = after.order.filter((k) => k >= 0).length;
      if (reopened.doc.numPages !== physical) {
        useFeedback.getState().toast("删不掉这一页：生成出来的页数和页序对不上，原来的文件没动。", "error");
        return;
      }
      after.bytes = shrunk;
      after.opened = reopened;

      const gone: Side = { ...after, bytes, opened, order: s.pageOrder, sizes: s.sizes, rotations: s.rotations, ink: s.ink, objects: s.objects, aliases: s.aliases, vRots: s.vRots, page: s.currentPage };
      const folder = useLibrary.getState().docFolder(id);
      const pdfPath = joinPath(folder, "原文.pdf");

      /** 页序、页数、方向、笔迹、批注、当前页一起换掉——盘上和界面上永远是同一份。 */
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
            // 写盘期间换了文档：字节仍写进它自己的文件夹，但全局会话不许被换回旧文档。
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

      // 2) 写盘成功才改界面：写不进去就当没删过，页还在。
      // 删页是异步的：等它算完用户可能已经切到别的文档了，那就当这次删除没发生。
      if (get().id !== id) {
        console.warn("[页操作] 删页算完时已经切到别的文档，丢弃这次结果");
        void closePdf(reopened.doc);
        return;
      }
      busy = true;
      try {
        await writeBinary(pdfPath, shrunk);
      } catch {
        busy = false;
        useFeedback.getState().toast("删不掉这一页：写不进文档文件夹，原来的 PDF 没动。", "error");
        return;
      }
      busy = false;
      if (get().id !== id) {
        console.warn("[页操作] 删页写盘后已经切到别的文档，不再改当前画面");
        void closePdf(reopened.doc);
        return;
      }
      setSession(reopened, shrunk);
      paint(after);
      await persist(after, "删页");

      // 落盘那段也是窗口：切走了就不许把这条命令压进现在这份文档的栈（undo 会把旧页面贴上来）。
      if (get().id !== id) {
        console.warn("[页操作] 删页落盘后已经切到别的文档，这次不进撤销栈");
        return;
      }

      const undo = () => {
        paint(gone);
        void persist(gone, "撤销删页");
      };
      const redo = () => {
        paint(after);
        void persist(after, "重做删页");
      };
      pushHistory("删除页", undo, redo);
    },
  };
}
