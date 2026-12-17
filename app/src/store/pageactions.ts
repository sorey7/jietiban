// 页面操作里「转 90°」和「复制页」这两件（删页、调序在 store/doc.ts 里）。
// 单独放一份是为了 store/doc.ts 不超过 300 行，做法和 store/inkactions.ts 一样，只通过传进来的函数改状态。
//
// · 复制页（插2，2026-11-22）：**不再重写 PDF**，只插一个「虚拟页」（负数页键，见 store/vpages.ts）。
//   原来那套「整份 load + save + reopen」在 25MB / 127 页上要 33 秒，用户点一下等半分钟。
// · 转 90°：原件页的角度记进 library.json（原文.pdf 里不动，导出的 /Rotate 由导出时补），
//   复制页的角度记在 vRots 上；重开文档时 store/doc.ts 会按它把纸和笔迹摆回来。
// · 撤销/重做这两件事时，盘上的记录和角度跟着一起回退。
import {
  displayedSize,
  rawSizeFromDisplayed,
  rotateDisplayPoint,
  rotateDisplayRect,
  type Rotation,
} from "../ink/coords";
import type { Stroke } from "../ink/types";
import type { ObjBook, PageObject } from "../objects/types";
import { useFeedback } from "../ui/feedback";
import type { DocState } from "./doc";
import { useLibrary } from "./library";
import { nextVirtualKey } from "./vpages";

export interface PageContext {
  get: () => DocState;
  set: (patch: Partial<DocState> | ((s: DocState) => Partial<DocState>)) => void;
  pushHistory: (label: string, undo: () => void, redo: () => void) => void;
}

/** 一笔上的每个点跟着纸转过去（坐标换算全部走 ink/coords.ts）。 */
function rotateStrokes(
  strokes: Stroke[],
  from: Rotation,
  to: Rotation,
  w: number,
  h: number,
): Stroke[] {
  return strokes.map((one) => ({
    ...one,
    points: one.points.map((p) => {
      const q = rotateDisplayPoint(p.x, p.y, from, to, w, h);
      return { ...p, x: q.x, y: q.y };
    }),
  }));
}

/** 批注对象跟着纸转：外框按四角取包围盒，引线两端各转一次。 */
function rotateObjects(
  list: PageObject[],
  from: Rotation,
  to: Rotation,
  w: number,
  h: number,
): PageObject[] {
  const box = (rect: { x: number; y: number; w: number; h: number }) => rotateDisplayRect(rect, from, to, w, h);
  return list.map((obj) => {
    switch (obj.kind) {
      case "text":
      case "note":
      case "shape":
      case "image":
      case "stamp":
        return { ...obj, ...box(obj) };
      case "callout": {
        const a = rotateDisplayPoint(obj.a.x, obj.a.y, from, to, w, h);
        const b = rotateDisplayPoint(obj.b.x, obj.b.y, from, to, w, h);
        return { ...obj, a, b };
      }
      case "mark":
        return { ...obj, rects: obj.rects.map(box) };
      default:
        return obj;
    }
  });
}

function patchAt<T>(list: T[], index: number, value: T): T[] {
  const next = list.slice();
  next[index] = value;
  return next;
}

export function makePageActions(ctx: PageContext) {
  const { get, set, pushHistory } = ctx;

  /** 把每页的方向写进 library.json（一页一个角度）。 */
  const saveRotations = (id: string | null, rotations: Rotation[]) => {
    if (!id) return;
    void useLibrary
      .getState()
      .updateEntry(id, { rotations: rotations.slice() })
      .catch(() =>
        useFeedback.getState().toast("这一页的方向没写进资料库，下次打开可能还是原来的方向。", "error"),
      );
  };

  /** 把一页的旋转、尺寸、笔迹、批注一起换成新的（撤销就是换回旧的）。 */
  const applyTurn = (
    key: number,
    rotation: Rotation,
    size: { width: number; height: number },
    ink: Stroke[],
    objects: PageObject[],
  ) => {
    set((s) => ({
      // 复制出来的页（负数键）没有自己的尺寸表，角度记在 vRots 上，尺寸按角度算出来。
      rotations: key >= 0 ? patchAt(s.rotations, key, rotation) : s.rotations,
      vRots: key < 0 ? { ...s.vRots, [key]: rotation } : s.vRots,
      sizes: key >= 0 ? patchAt(s.sizes, key, size) : s.sizes,
      ink: { ...s.ink, [key]: ink },
      objects: { ...s.objects, [key]: objects },
      layoutTick: s.layoutTick + 1,
      viewReady: false,
      revision: s.revision + 1,
      dirty: s.dirty + 1,
    }));
    // 转完（或撤销、重做回来）立刻把角度落盘，关掉程序也不会丢。
    if (key >= 0) {
      saveRotations(get().id, get().rotations);
    } else {
      const id = get().id;
      if (!id) return;
      const vRots = get().vRots;
      void useLibrary
        .getState()
        .updateEntry(id, { vRots })
        .catch(() => useFeedback.getState().toast("这一页的方向没写进资料库，下次打开可能还是原来的方向。", "error"));
    }
  };

  const rotatePageAt = (display: number) => {
    const s = get();
    const key = s.pageKeyAt(display);
    const box = s.sizeOfKey(key);
    if (!box) return;
    const before = s.rotOfKey(key);
    const after = ((before + 90) % 360) as Rotation;
    // 文档里只存了「显示尺寸」，先换回原件尺寸，再算转完以后的显示尺寸。
    const raw = rawSizeFromDisplayed(box.width, box.height, before);
    const shown = displayedSize(raw.width, raw.height, after);
    const size = { width: shown.width, height: shown.height };
    const inkBefore = s.ink[key] ?? [];
    const objsBefore = s.objects[key] ?? [];
    const inkAfter = rotateStrokes(inkBefore, before, after, raw.width, raw.height);
    const objsAfter = rotateObjects(objsBefore, before, after, raw.width, raw.height);

    applyTurn(key, after, size, inkAfter, objsAfter);
    pushHistory(
      "旋转页",
      () => applyTurn(key, before, box, inkBefore, objsBefore),
      () => applyTurn(key, after, size, inkAfter, objsAfter),
    );
  };

  /** 页面上的笔迹、批注、复制页别名整体换成一本（撤销复制页时用）。 */
  const restoreBook = (
    order: number[],
    ink: DocState["ink"],
    objects: ObjBook,
    aliases: DocState["aliases"],
    vRots: DocState["vRots"],
    page: number,
  ) => {
    set((st) => ({
      pageOrder: order,
      pageCount: order.length,
      ink,
      objects,
      aliases,
      vRots,
      currentPage: page,
      viewReady: false,
      layoutTick: st.layoutTick + 1,
      revision: st.revision + 1,
      dirty: st.dirty + 1,
    }));
  };

  /**
   * 复制一页：**不重写 PDF**，只插一个「虚拟页」（负数页键）并跳过去。
   *
   * 为什么不再像第 14 轮那样把这一页真塞进 PDF 字节里：25.2 MB / 127 页实测
   * `PDFDocument.load` 14.4 s + `save` 18.4 s ≈ 33 秒（pdf-lib 必须整份解析再整份序列化，
   * 没有增量更新），用户点一下要等半分钟。而复制页的题面和原件那一页**一模一样**，
   * 所以只记「借的是哪一页」（`aliases`），渲染、缩略图、导出都顺着这条别名去取页。
   * 代价转移到了「保存一份带笔迹的 PDF / 打印」——那本来就要整份重写，而且用户明说不敏感。
   *
   * S35（用户 2026-11-19 反馈）：复制出来的新页**不带笔迹、不带批注** —— 他要的是
   * 「同一道题再来一份、手写清空」。这里刻意连批注对象（文字框/便签/图章/形状）也不复制：
   * 那些同样是他的批注，不是题面的一部分。要留着的那份原页一个字都没动。
   */
  const duplicatePageAt = async (display: number): Promise<number | null> => {
    const s = get();
    if (!s.id) return null;
    const key = s.pageKeyAt(display);
    const phys = s.physOf(key);
    if (!s.sizes[phys]) return null;
    // 借的那一页可能本身就是复制页：一律记成最终的物理页，别串成别名链。
    const vkey = nextVirtualKey(s.aliases);
    const rot = s.rotOfKey(key);

    const orderBefore = s.pageOrder;
    const at = orderBefore.indexOf(key);
    const orderAfter = orderBefore.slice();
    orderAfter.splice((at < 0 ? display : at) + 1, 0, vkey);
    const inkBefore = s.ink;
    const objectsBefore = s.objects;
    const aliasesBefore = s.aliases;
    const vRotsBefore = s.vRots;
    const pageBefore = s.currentPage;
    const inkAfter = { ...s.ink, [vkey]: [] as Stroke[] };
    const objectsAfter: ObjBook = { ...s.objects, [vkey]: [] };
    const aliasesAfter = { ...s.aliases, [vkey]: phys };
    const vRotsAfter = { ...s.vRots, [vkey]: rot };
    const jumpTo = (at < 0 ? display : at) + 2;

    const persist = (order: number[], aliases: DocState["aliases"], vRots: DocState["vRots"]) => {
      void useLibrary
        .getState()
        .updateEntry(s.id as string, { pageCount: order.length, pageOrder: order, aliases, vRots })
        .catch(() => useFeedback.getState().toast("页数没写进资料库，下次打开可能少一页。", "error"));
    };

    const applyCopy = () => {
      set((st) => ({
        pageOrder: orderAfter,
        pageCount: orderAfter.length,
        ink: inkAfter,
        objects: objectsAfter,
        aliases: aliasesAfter,
        vRots: vRotsAfter,
        currentPage: jumpTo,
        viewReady: false,
        layoutTick: st.layoutTick + 1,
        revision: st.revision + 1,
        dirty: st.dirty + 1,
      }));
      persist(orderAfter, aliasesAfter, vRotsAfter);
    };

    applyCopy();
    pushHistory(
      "复制页",
      () => {
        restoreBook(orderBefore, inkBefore, objectsBefore, aliasesBefore, vRotsBefore, pageBefore);
        persist(orderBefore, aliasesBefore, vRotsBefore);
      },
      () => {
        restoreBook(orderAfter, inkAfter, objectsAfter, aliasesAfter, vRotsAfter, jumpTo);
        persist(orderAfter, aliasesAfter, vRotsAfter);
      },
    );
    return jumpTo;
  };

  return { rotatePageAt, duplicatePageAt };
}
