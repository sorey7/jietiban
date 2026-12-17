// 「文档工具」要做的事：把页段看懂（1-5, 6-10, 11），再按页段切出新的 PDF。
// 合并、拆分、提取三件事都走这里；三种都是先在内存里把整份做出来，
// 全部成功以后才写进资料库，所以中途出错、取消，都不会留下一半的文件。
import { PDFDocument, degrees } from "pdf-lib";
import type { Rotation } from "../ink/coords";
import { makeId } from "../ink/geometry";
import type { InkBook } from "../ink/types";
import type { ObjBook, PageObject } from "../objects/types";

/** 一段页段，页码是「人看的页码」（1 开始，含两端）。 */
export interface PageRange {
  from: number;
  to: number;
}

export type ParseOutcome = { ok: true; ranges: PageRange[] } | { ok: false; error: string };

/** 逗号（中英）、顿号、分号、空白都能分段。 */
const SPLIT = /[,，、;；\s]+/;
const ONE = /^(\d+)\s*(?:[-–—~到]\s*(\d*))?$/;

/**
 * 把输入框里那串页段看成一串页码区间。
 * 写错的一律给一句中文，绝不猜、也绝不生成半份文件：
 * 空、abc、0、1-、5-3、超出总页数，都算错。
 */
export function parseRanges(text: string, total: number): ParseOutcome {
  const raw = (text ?? "").trim();
  if (!raw) return { ok: false, error: "页段还空着。像 1-5 或 1-5, 8, 11-13 这样写。" };
  const chunks = raw.split(SPLIT).filter(Boolean);
  if (chunks.length === 0) return { ok: false, error: "页段里没有页码。像 1-5 或 1-5, 8 这样写。" };
  const ranges: PageRange[] = [];
  for (const chunk of chunks) {
    const hit = ONE.exec(chunk);
    if (!hit) {
      return { ok: false, error: `「${chunk}」看不懂：页段只能写数字和短横线，例如 1-5。` };
    }
    const hasDash = /[-–—~到]/.test(chunk);
    const from = Number(hit[1]);
    if (hasDash && (hit[2] ?? "") === "") {
      return { ok: false, error: `「${chunk}」后面还缺一个页码，写成 1-5 这样。` };
    }
    const to = hasDash ? Number(hit[2]) : from;
    if (from < 1 || to < 1) {
      return { ok: false, error: `第 0 页不存在，页码从 1 开始。` };
    }
    if (from > total || to > total) {
      const over = from > total ? from : to;
      return { ok: false, error: `第 ${over} 页不存在，这份文档一共 ${total} 页。` };
    }
    if (to < from) {
      return { ok: false, error: `「${chunk}」是倒着写的（${from} 到 ${to}），前面那个数要比后面小。` };
    }
    ranges.push({ from, to });
  }
  return { ok: true, ranges };
}

/** 页段展开成「原件里的第几页」（0 开始），按页段的先后排。 */
export function collectIndexes(order: number[], ranges: PageRange[]): number[] {
  const out: number[] = [];
  for (const range of ranges) {
    for (let page = range.from; page <= range.to; page++) {
      out.push(order[page - 1] ?? page - 1);
    }
  }
  return out;
}

/** 页段的写法：「1-5」/「11」。 */
export function rangeLabel(range: PageRange): string {
  return range.from === range.to ? `${range.from}` : `${range.from}-${range.to}`;
}

/** 手上这一份文档的全部家当（页序、方向、笔迹、批注都在里面）。 */
export interface DocSnapshot {
  bytes: Uint8Array;
  order: number[];
  rotations: Rotation[];
  ink: InkBook;
  objects: ObjBook;
}

/** 做出来的一份新文档：字节 + 它的笔迹和批注（页号从 0 数）。 */
export interface Piece {
  name: string;
  bytes: Uint8Array;
  ink: InkBook;
  objects: ObjBook;
  pages: number;
}

export interface Hooks {
  onProgress?: (done: number, total: number) => void;
  isCancelled?: () => boolean;
}

export async function loadSource(bytes: Uint8Array): Promise<PDFDocument> {
  return PDFDocument.load(bytes, { ignoreEncryption: true });
}

function cloneObj(obj: PageObject): PageObject {
  const fresh = { ...obj, id: makeId() } as PageObject;
  if (fresh.kind === "mark") return { ...fresh, rects: fresh.rects.map((r) => ({ ...r })) };
  if (fresh.kind === "callout") return { ...fresh, a: { ...fresh.a }, b: { ...fresh.b } };
  if (fresh.kind === "shape" && fresh.points) return { ...fresh, points: fresh.points.map((p) => ({ ...p })) };
  return fresh;
}

/**
 * 从一份文档里挑几页做成一份新的 PDF。
 * 每一页的方向（转过 90° 的）按 /Rotate 写进新文件，笔迹的坐标就还是那套显示坐标，不用重算。
 */
export async function buildPiece(
  src: PDFDocument,
  snap: DocSnapshot,
  indexes: number[],
  name: string,
  hooks: Hooks,
  startAt = 0,
  total = indexes.length,
): Promise<Piece | null> {
  const pdf = await PDFDocument.create();
  const ink: InkBook = {};
  const objects: ObjBook = {};
  let done = startAt;
  for (let i = 0; i < indexes.length; i++) {
    if (hooks.isCancelled?.()) return null;
    // 每三页让出去一回：进度条能刷新，「取消」按钮也才点得到。
    if (i % 3 === 0) await new Promise((r) => setTimeout(r, 0));
    const [copied] = await pdf.copyPages(src, [indexes[i]]);
    const page = pdf.addPage(copied);
    const rotation = (snap.rotations[indexes[i]] ?? 0) as Rotation;
    page.setRotation(degrees(rotation));
    const strokes = snap.ink[indexes[i]] ?? [];
    if (strokes.length > 0) ink[i] = strokes.map((one) => ({ ...one, id: makeId() }));
    const list = snap.objects[indexes[i]] ?? [];
    if (list.length > 0) objects[i] = list.map(cloneObj);
    done += 1;
    hooks.onProgress?.(done, total);
  }
  const bytes = await pdf.save();
  return { name, bytes, ink, objects, pages: indexes.length };
}

/** 合并：按选中的顺序把几份文档接起来，每页的来源都记下来（交回单要报第一页和最后一页）。 */
export interface MergeResult {
  piece: Piece | null;
  from: { name: string; page: number }[];
  pages: number;
}

export async function mergeDocs(
  sources: { name: string; snap: DocSnapshot }[],
  name: string,
  hooks: Hooks,
): Promise<MergeResult> {
  const total = sources.reduce((n, one) => n + one.snap.order.length, 0);
  const pdf = await PDFDocument.create();
  const ink: InkBook = {};
  const objects: ObjBook = {};
  const from: { name: string; page: number }[] = [];
  let offset = 0;
  for (const source of sources) {
    if (hooks.isCancelled?.()) return { piece: null, from, pages: 0 };
    const src = await loadSource(source.snap.bytes);
    for (let i = 0; i < source.snap.order.length; i++) {
      if (hooks.isCancelled?.()) return { piece: null, from, pages: 0 };
      // 每三页让出去一回，进度和「取消」才跟得上。
      if (i % 3 === 0) await new Promise((r) => setTimeout(r, 0));
      const key = source.snap.order[i];
      const [copied] = await pdf.copyPages(src, [key]);
      const page = pdf.addPage(copied);
      page.setRotation(degrees((source.snap.rotations[key] ?? 0) as Rotation));
      const strokes = source.snap.ink[key] ?? [];
      if (strokes.length > 0) ink[offset] = strokes.map((one) => ({ ...one, id: makeId() }));
      const list = source.snap.objects[key] ?? [];
      if (list.length > 0) objects[offset] = list.map(cloneObj);
      from.push({ name: source.name, page: i + 1 });
      offset += 1;
      hooks.onProgress?.(offset, total);
    }
  }
  const bytes = await pdf.save();
  return { piece: { name, bytes, ink, objects, pages: offset }, from, pages: offset };
}
