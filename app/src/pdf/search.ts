// 全文搜索：把每一页的文字取出来，按字符串找。
// 中文不用分词——pdfjs 给的就是 Unicode 字符串，直接按字符找就是「能搜中文」。
import { Util, type PDFDocumentProxy } from "pdfjs-dist";

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** 一段文字在页面坐标（点，原点左上，y 向下）里的框。 */
interface Span extends Rect {
  start: number;
  end: number;
}

export interface PageText {
  page: number;
  text: string;
  spans: Span[];
}

export interface Hit {
  id: number;
  page: number;
  start: number;
  end: number;
  snippet: string;
  rects: Rect[];
}

/** 取一页的文字，并把每一段的框算成页面坐标。 */
export async function readPageText(
  doc: PDFDocumentProxy,
  pageNumber: number,
): Promise<PageText> {
  const page = await doc.getPage(pageNumber);
  // 框一律按「未旋转」取（rotation: 0），转过的页在画的时候再跟着纸转（SearchMarks）。
  // 这样搜完再转页、转完再搜，存下来的框都是同一套坐标，不会各算一套（2026-11-30 夜1）。
  const viewport = page.getViewport({ scale: 1, rotation: 0 });
  const content = await page.getTextContent();
  let text = "";
  const spans: Span[] = [];
  let lastBaseline: number | null = null;
  for (const item of content.items) {
    const piece = item as { str?: string; transform?: number[]; width?: number };
    const str = typeof piece.str === "string" ? piece.str : "";
    if (!str || !piece.transform) continue;
    const m = Util.transform(viewport.transform, piece.transform);
    const height = Math.abs(m[3]) || Math.abs(m[0]) || 10;
    const baseline = m[5];
    // 换行：基线跳了一大截，就插一个换行符，免得「上一行末尾」和「下一行开头」被拼成一个词。
    if (lastBaseline !== null && Math.abs(baseline - lastBaseline) > height * 0.6) {
      text += "\n";
    }
    lastBaseline = baseline;
    const width = Number(piece.width ?? 0) * viewport.scale;
    spans.push({
      start: text.length,
      end: text.length + str.length,
      x: m[4],
      y: baseline - height,
      w: width,
      h: height,
    });
    text += str;
  }
  page.cleanup();
  return { page: pageNumber, text, spans };
}

function rectsFor(pt: PageText, start: number, end: number): Rect[] {
  const rects: Rect[] = [];
  for (const span of pt.spans) {
    if (span.end <= start || span.start >= end) continue;
    const from = Math.max(start, span.start) - span.start;
    const to = Math.min(end, span.end) - span.start;
    const total = Math.max(1, span.end - span.start);
    const ratioFrom = from / total;
    const ratioTo = to / total;
    rects.push({
      x: span.x + span.w * ratioFrom,
      y: span.y,
      w: Math.max(1.5, span.w * (ratioTo - ratioFrom)),
      h: span.h,
    });
  }
  return rects;
}

function snippetOf(text: string, start: number, end: number): string {
  const before = text.slice(Math.max(0, start - 24), start).replace(/\n/g, " ");
  const after = text.slice(end, Math.min(text.length, end + 24)).replace(/\n/g, " ");
  return `${before}${text.slice(start, end)}${after}`.replace(/\s+/g, " ").trim();
}

/** 在这一页里找全部出现的地方。英文不分大小写，中文按字符完全一致。 */
export function findInPage(pt: PageText, query: string): Omit<Hit, "id">[] {
  const needle = query.trim();
  if (!needle) return [];
  const hay = pt.text.toLowerCase();
  const low = needle.toLowerCase();
  const hits: Omit<Hit, "id">[] = [];
  let from = 0;
  for (;;) {
    const at = hay.indexOf(low, from);
    if (at < 0) break;
    const end = at + needle.length;
    hits.push({
      page: pt.page,
      start: at,
      end,
      snippet: snippetOf(pt.text, at, end),
      rects: rectsFor(pt, at, end),
    });
    from = end > at ? end : at + 1;
  }
  return hits;
}
